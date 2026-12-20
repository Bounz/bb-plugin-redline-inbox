// Turns each pill of this plugin into what the agent reads when the user's
// message goes: the quoted passage and the comment. Marks the annotation sent,
// so a question card shows what went. Keeps the questions of every reply, so
// the Inbox counts the unanswered ones. And tells the agent to ask questions
// as question blocks, which the app draws as cards.
import type { BbPluginApi, JsonValue } from "@get-bb/plugin-sdk";
import {
  ANNOTATIONS_CHANGED,
  ANNOTATIONS_KEY,
  formatAnnotation,
  MENTION_PROVIDER,
  parsePillId,
  QUESTIONS_KEY,
  readAnnotations,
  readQuestions,
  readReplaced,
  REPLACED_KEY,
} from "./lib/feedback";
import { HIDE_ADD_TO_CHAT, INBOX_PANEL_ID, LINK_PREVIEW } from "./lib/settings";
import { ACTION_INSTRUCTIONS } from "./lib/action";
import { askedIn, QUESTION_INSTRUCTIONS, replacesQuestion } from "./lib/question";

// bb's own navigation icons in its default order; "new thread" is Home.
const HOME_ICON = "__bb__/new-thread";
const SEARCH_ICON = "__bb__/search-threads";
const BB_ICONS = [HOME_ICON, SEARCH_ICON, "__bb__/extensions", "__bb__/skills", "__bb__/automations"];

const isKeyList = (value: unknown): value is string[] => Array.isArray(value) && value.every((key) => typeof key === "string");

export default async function plugin(bb: BbPluginApi) {
  const { pluginId } = bb;
  // bb resolves the pills of one message together: their writes go one after
  // another, so no mark overwrites another.
  let writes: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = writes.then(work);
    writes = next.catch(() => undefined);
    return next;
  };

  bb.settings.define({
    [HIDE_ADD_TO_CHAT]: {
      type: "boolean",
      label: "Hide bb's Add to chat",
      description:
        "In the selection menu over an agent message, show only Comment: bb's own Add to chat pastes the quote as plain text.",
      default: false,
    },
    [LINK_PREVIEW]: {
      type: "boolean",
      label: "Preview pictures on hover",
      description: "Hover over a link to a local picture to see a small preview of it under the link.",
      default: true,
    },
  });

  // bb puts a new plugin's icon last. The first time, when the user has no
  // place for this one yet, it goes right under Home; after that the order is
  // the user's. bb shows an icon it has no place for, but hides a placed one
  // missing from the user's list of visible icons, so that list gets it too.
  const placeIcon = async () => {
    const ours = `${pluginId}/${INBOX_PANEL_ID}`;
    const { preferences } = await bb.sdk.system.uiPreferences.list();
    const order = preferences["sidebar.pluginPanelOrder"];
    const visible = preferences["sidebar.visiblePluginPanels"];
    if (!isKeyList(order?.value)) throw new Error("bb has no order of the navigation icons");
    if (order.value.includes(ours)) return;
    // bb's own icons the user never moved come first, as bb draws them.
    const unplaced = BB_ICONS.filter((key) => !(order.value as string[]).includes(key));
    const placed = [...unplaced, ...order.value];
    placed.splice(placed.indexOf(HOME_ICON) + 1, 0, ours);
    if (isKeyList(visible?.value)) {
      const shown = [...visible.value, ...unplaced.filter((key) => key !== SEARCH_ICON), ours];
      await bb.sdk.system.uiPreferences.set({ key: "sidebar.visiblePluginPanels", value: [...new Set(shown)], expectedRevision: visible.revision });
    }
    await bb.sdk.system.uiPreferences.set({ key: "sidebar.pluginPanelOrder", value: placed, expectedRevision: order.revision });
  };
  // Only a matter of looks: the plugin works without it.
  placeIcon().catch((error) => bb.log.error(`Placing the Inbox icon failed: ${String(error)}`));

  // The unsent annotations of each thread as they were when the user last sent
  // a message. bb takes the whole draft on a send, so one of them still unsent
  // when the turn ends had no pill in that message: its pill was deleted. The
  // end of the turn forgets them. Kept in memory: after a restart the next send
  // starts again.
  const unsentAtSend = new Map<string, Set<string>>();

  bb.ui.registerMentionProvider({
    id: MENTION_PROVIDER,
    label: "Comments",
    // Pills are only put in by the plugin, never picked from the menu.
    search: () => [],
    resolve: (itemId) =>
      inTurn(async () => {
        const target = parsePillId(itemId);
        if (target === null) throw new Error("This pill is broken. Remove it and comment again.");
        const list = readAnnotations(await bb.sdk.threads.getPluginMetadata({ pluginId, threadId: target.threadId }));
        const annotation = list.find((item) => item.id === target.annotationId);
        if (!annotation) throw new Error("This comment no longer exists. Remove its pill and comment again.");
        const unsent = unsentAtSend.get(target.threadId) ?? new Set<string>();
        for (const item of list) if (item.sentAt === undefined && item.id !== annotation.id) unsent.add(item.id);
        unsentAtSend.set(target.threadId, unsent);
        const sent = list.map((item) => (item.id === annotation.id ? { ...item, sentAt: Date.now() } : item));
        await bb.sdk.threads.updatePluginMetadata({
          pluginId,
          threadId: target.threadId,
          set: { [ANNOTATIONS_KEY]: sent as unknown as JsonValue },
        });
        bb.realtime.publish(ANNOTATIONS_CHANGED, target.threadId);
        return { context: formatAnnotation(annotation) };
      }),
  });

  bb.agents.contributeInstructions(() => `${QUESTION_INSTRUCTIONS}\n\n${ACTION_INSTRUCTIONS}`);

  // What the agent wrote in the thread's last turn, oldest first. An agent may
  // write on after a question, so the last text alone is not enough.
  const turnTexts = async (threadId: string) => {
    const texts: { text: string; at: number }[] = [];
    let beforeSeq: number | undefined;
    for (;;) {
      const events = await bb.sdk.threads.events.list({ threadId, order: "desc", types: ["turn/started", "item/completed"], beforeSeq });
      for (const event of events) {
        if (event.type === "turn/started") return texts.reverse();
        if (event.type !== "item/completed") continue;
        const { item } = event.data;
        if (item.type === "agentMessage" && !item.parentToolCallId) texts.push({ text: item.text, at: event.createdAt });
      }
      if (events.length === 0) return texts.reverse();
      beforeSeq = events[events.length - 1].seq;
    }
  };

  // At the end of a turn: keep the questions of its replies, so the Inbox counts
  // the ones still unanswered after the thread moves on (a question asked again
  // is kept once, with the time of its latest asking); and forget the
  // annotations whose pills were deleted before the last send.
  bb.events.on("thread.idle", ({ thread }) =>
    inTurn(async () => {
      const metadata = await bb.sdk.threads.getPluginMetadata({ pluginId, threadId: thread.id });
      const set: Record<string, JsonValue> = {};

      let questions = readQuestions(metadata);
      let closed = readReplaced(metadata);
      const texts = await turnTexts(thread.id);
      const turnEndedAt = Date.now();
      for (const { text, at } of texts) {
        const blocks = askedIn(text);
        const asked = blocks.map(({ question }) => question);
        const lines = blocks.flatMap(({ replaces }) => replaces);
        // An earlier question a `Replaces:` line names, unless this text asks it again word for word.
        const isReplaced = (question: string) => !asked.includes(question) && lines.some((line) => replacesQuestion(line, question));
        const kept = questions.filter(({ question }) => !asked.includes(question));
        const replaced = kept.filter(({ question }) => isReplaced(question)).map(({ question }) => question);
        questions = [...kept.filter(({ question }) => !replaced.includes(question)), ...asked.map((question) => ({ question, at, turnEndedAt }))];
        closed = [...new Set([...closed.filter((question) => !asked.includes(question)), ...replaced])];
      }
      if (texts.some(({ text }) => askedIn(text).length > 0)) {
        set[QUESTIONS_KEY] = questions as unknown as JsonValue;
        set[REPLACED_KEY] = closed;
      }

      const deleted = unsentAtSend.get(thread.id);
      unsentAtSend.delete(thread.id);
      if (deleted) {
        const list = readAnnotations(metadata);
        const kept = list.filter((item) => !(deleted.has(item.id) && item.sentAt === undefined));
        if (kept.length < list.length) set[ANNOTATIONS_KEY] = kept as unknown as JsonValue;
      }

      if (Object.keys(set).length === 0) return;
      await bb.sdk.threads.updatePluginMetadata({ pluginId, threadId: thread.id, set });
      bb.realtime.publish(ANNOTATIONS_CHANGED, thread.id);
    }).catch((error) => bb.log.error(`Ending the turn of ${thread.id} failed: ${String(error)}`)),
  );
}
