// Turns each pill of this plugin into what the agent reads when the user's
// message goes: the quoted passage and the comment. Marks the annotation sent,
// so a question card shows what went. Keeps the questions of every reply, so
// the Inbox counts the unanswered ones. And tells the agent to ask questions
// as question blocks, which the app draws as cards.
import type { BbPluginApi, JsonValue } from "@get-bb/plugin-sdk";
import {
  ANNOTATIONS_CHANGED,
  ANNOTATIONS_KEY,
  CLOSINGS_KEY,
  formatAnnotation,
  MENTION_PROVIDER,
  parsePillId,
  QUESTIONS_KEY,
  readAnnotations,
  readClosings,
  readQuestions,
  readReplaced,
  readRevision,
  readSnapshot,
  REPLACED_KEY,
  REVISION_KEY,
  worthKeeping,
  type Annotation,
  type Changed,
  type Snapshot,
} from "./lib/feedback";
import { annotationContract } from "./lib/rpc";
import { HIDE_ADD_TO_CHAT, INBOX_PANEL_ID, LINK_PREVIEW } from "./lib/settings";
import { ACTION_INSTRUCTIONS } from "./lib/action";
import { QUESTION_INSTRUCTIONS } from "./lib/question";
import { CLOSE_INSTRUCTIONS, type UserText } from "./lib/close";
import { settleTurn } from "./lib/turn";

// bb's own navigation icons in its default order; "new thread" is Home.
const HOME_ICON = "__bb__/new-thread";
const SEARCH_ICON = "__bb__/search-threads";
const BB_ICONS = [HOME_ICON, SEARCH_ICON, "__bb__/extensions", "__bb__/skills", "__bb__/automations"];

/** What the thread's log says of a message: it went to the agent, or the agent did not get it after all. */
const SEND_EVENTS = ["client/turn/requested", "client/turn/rejected"] as const;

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

  /** Write a thread's data under the next revision and tell every window. Run it inside inTurn. */
  const commit = async (threadId: string, metadata: Record<string, unknown>, set: Record<string, JsonValue>): Promise<Snapshot> => {
    const revision = readRevision(metadata) + 1;
    await bb.sdk.threads.updatePluginMetadata({ pluginId, threadId, set: { ...set, [REVISION_KEY]: revision } });
    bb.realtime.publish(ANNOTATIONS_CHANGED, { threadId, revision } satisfies Changed);
    return readSnapshot({ ...metadata, ...set, [REVISION_KEY]: revision });
  };

  /** Change a thread's annotations; the data as it is after. No write when `edit` gives the list back. */
  const change = (threadId: string, edit: (list: Annotation[]) => Annotation[] | Promise<Annotation[]>) =>
    inTurn(async () => {
      const metadata = await bb.sdk.threads.getPluginMetadata({ pluginId, threadId });
      const list = readAnnotations(metadata);
      const next = await edit(list);
      if (next === list) return readSnapshot(metadata);
      return commit(threadId, metadata, { [ANNOTATIONS_KEY]: next as unknown as JsonValue });
    });

  bb.rpc.register(annotationContract, {
    // A card has one answer. An unsent one may have its pill in a draft on
    // another device: the new answer takes its place, so both pills say the same.
    add: async ({ threadId, annotation }) => {
      const added: Annotation = { ...annotation, id: crypto.randomUUID(), createdAt: Date.now() };
      const snapshot = await change(threadId, (list) => {
        const answers = list.filter((item) => item.card !== undefined && item.card === added.card);
        if (answers.some((item) => item.sentAt !== undefined || item.queuedIn !== undefined)) throw new Error("This card already has an answer");
        const earlier = answers.at(-1);
        if (earlier) added.id = earlier.id;
        return [...list.filter((item) => item !== earlier), added];
      });
      return { annotation: added, snapshot };
    },
    update: ({ threadId, id, patch }) =>
      change(threadId, (list) => {
        if (!list.some((item) => item.id === id)) throw new Error("This comment no longer exists");
        return list.map((item) => (item.id === id ? { ...item, ...patch } : item));
      }),
    // A card's answer the agent has stays: the pill may come from a draft on another device.
    remove: ({ threadId, id }) =>
      change(threadId, (list) => list.filter((item) => item.id !== id || (item.card !== undefined && item.sentAt !== undefined))),
  });

  bb.ui.registerMentionProvider({
    id: MENTION_PROVIDER,
    label: "Comments",
    // Pills are only put in by the plugin, never picked from the menu.
    search: () => [],
    resolve: async (itemId) => {
      const target = parsePillId(itemId);
      if (target === null) throw new Error("This pill is broken. Remove it and comment again.");
      const metadata = await inTurn(() => bb.sdk.threads.getPluginMetadata({ pluginId, threadId: target.threadId }));
      const annotation = readAnnotations(metadata).find((item) => item.id === target.annotationId);
      if (!annotation) throw new Error("This comment no longer exists. Remove its pill and comment again.");
      return { context: formatAnnotation(annotation) };
    },
  });

  type Content = readonly { type: string; mentions?: readonly { resource: object }[] }[];
  const pillsOf = (content: Content) =>
    content
      .flatMap(({ mentions }) => mentions ?? [])
      .map(({ resource }) => resource as { kind: string; pluginId?: string; itemId?: string })
      .filter((resource) => resource.kind === "plugin" && resource.pluginId === pluginId)
      .map(({ itemId }) => parsePillId((itemId ?? "").slice(MENTION_PROVIDER.length + 1))?.annotationId);

  // Where the pills that left the draft are, as bb has it: in a message the
  // thread's log says went to the agent, or in one that waits in its queue.
  // Reading a pill proves nothing: bb may still refuse the message, and a pill
  // pasted in another thread goes to that thread's agent. The log can also say
  // later that a message did not reach the agent: its pills are unsent again.
  const follow = (threadId: string) =>
    change(threadId, async (list) => {
      if (list.length === 0) return list;
      const [log, queue] = await Promise.all([
        bb.sdk.threads.events.list({ threadId, order: "desc", types: [...SEND_EVENTS] }),
        bb.sdk.threads.queuedMessages.list({ threadId }),
      ]);
      const rejected = new Set(log.flatMap((event) => (event.type === "client/turn/rejected" ? [event.data.requestId] : [])));
      // Newest first, so a pill sent twice keeps the first time it arrived; null: every message with it was rejected.
      const sent = new Map<string | undefined, number | null>();
      for (const event of log) {
        if (event.type !== "client/turn/requested") continue;
        const arrived = !rejected.has(event.data.requestId);
        for (const id of pillsOf(event.data.input)) if (arrived || !sent.has(id)) sent.set(id, arrived ? event.createdAt : null);
      }
      const queued = new Map(queue.flatMap((entry) => pillsOf(entry.content).map((id) => [id, entry.id] as const)));
      const next = list.map((item) => {
        const logged = sent.get(item.id);
        const sentAt = logged === null ? undefined : (item.sentAt ?? logged);
        const queuedIn = sentAt === undefined ? queued.get(item.id) : undefined;
        if (sentAt === item.sentAt && queuedIn === item.queuedIn) return item;
        const { sentAt: _sentAt, queuedIn: _queuedIn, ...rest } = item;
        return { ...rest, ...(sentAt !== undefined && { sentAt }), ...(queuedIn !== undefined && { queuedIn }) };
      });
      return next.some((item, index) => item !== list[index]) ? next : list;
    });
  bb.onDispose(
    bb.sdk.subscribe({
      event: "thread:changed",
      callback: ({ id, changes, metadata }) => {
        if (id === undefined) return;
        if (!changes.includes("queue-changed") && !SEND_EVENTS.some((type) => metadata?.eventTypes?.includes(type))) return;
        follow(id).catch((error) => bb.log.error(`Following the messages of ${id} failed: ${String(error)}`));
      },
    }),
  );

  bb.agents.contributeInstructions(() => `${QUESTION_INSTRUCTIONS}\n\n${ACTION_INSTRUCTIONS}\n\n${CLOSE_INSTRUCTIONS}`);

  // What the agent wrote in the thread's last turn, oldest first. An agent may
  // write on after a question, so the last text alone is not enough. A
  // subagent's turns and texts lie inside the turn and are not the agent's own.
  const turnTexts = async (threadId: string) => {
    const texts: { text: string; at: number; item: string; turn: string }[] = [];
    let beforeSeq: number | undefined;
    for (;;) {
      const events = await bb.sdk.threads.events.list({ threadId, order: "desc", types: ["turn/started", "item/completed"], beforeSeq });
      for (const event of events) {
        if (event.type === "turn/started" && !event.data.parentToolCallId) return texts.reverse();
        if (event.type !== "item/completed" || event.scope.kind !== "turn") continue;
        const { item } = event.data;
        if (item.type === "agentMessage" && !item.parentToolCallId) texts.push({ text: item.text, at: event.createdAt, item: item.id, turn: event.scope.turnId });
      }
      if (events.length === 0) return texts.reverse();
      beforeSeq = events[events.length - 1].seq;
    }
  };

  // What the user wrote in the thread since a time, newest first: their own
  // text of each message that reached the agent, without what pills add.
  const userTextsSince = async (threadId: string, since: number) => {
    const texts: UserText[] = [];
    const rejected = new Set<string>();
    let beforeSeq: number | undefined;
    for (;;) {
      const events = await bb.sdk.threads.events.list({ threadId, order: "desc", types: [...SEND_EVENTS], beforeSeq });
      for (const event of events) {
        if (event.createdAt <= since) return texts;
        if (event.type === "client/turn/rejected") rejected.add(event.data.requestId);
        else if (event.type === "client/turn/requested" && event.data.initiator === "user" && !rejected.has(event.data.requestId)) {
          const own = event.data.input.flatMap((part) => (part.type === "text" && !("visibility" in part && part.visibility === "agent-only") ? [part.text] : []));
          texts.push({ text: own.join("\n"), at: event.createdAt });
        }
      }
      if (events.length === 0) return texts;
      beforeSeq = events[events.length - 1].seq;
    }
  };

  // At the end of a turn: keep the questions of its replies, so the Inbox counts
  // the ones still unanswered after the thread moves on (a question asked again
  // is kept once, with the time of its latest asking); close the cards of
  // those asked again, and those the agent closed with a close block; and
  // forget the annotations no longer worth keeping.
  const endTurn = async (threadId: string) => {
    // Read at once: a queued message can start the next turn right away.
    const texts = await turnTexts(threadId);
    // The live signals can be missed while the server restarts.
    await follow(threadId);
    const turnEndedAt = Date.now();
    await inTurn(async () => {
      const metadata = await bb.sdk.threads.getPluginMetadata({ pluginId, threadId });
      const set: Record<string, JsonValue> = {};
      const annotations = readAnnotations(metadata);

      const cards = { questions: readQuestions(metadata), replaced: readReplaced(metadata), closings: readClosings(metadata) };
      const settled = await settleTurn(cards, texts, annotations, turnEndedAt, (since) => userTextsSince(threadId, since));
      if (settled) {
        set[QUESTIONS_KEY] = settled.questions as unknown as JsonValue;
        set[REPLACED_KEY] = settled.replaced as unknown as JsonValue;
        set[CLOSINGS_KEY] = settled.closings as unknown as JsonValue;
      }

      const kept = annotations.filter((annotation) => worthKeeping(annotation, turnEndedAt));
      if (kept.length < annotations.length) set[ANNOTATIONS_KEY] = kept as unknown as JsonValue;

      if (Object.keys(set).length > 0) await commit(threadId, metadata, set);
    });
  };
  const onTurnEnd = ({ thread }: { thread: { id: string } }) => {
    endTurn(thread.id).catch((error) => bb.log.error(`Ending the turn of ${thread.id} failed: ${String(error)}`));
  };
  bb.events.on("thread.idle", onTurnEnd);
  // A turn that ends in an error may have asked something before it.
  bb.events.on("thread.failed", onTurnEnd);
}
