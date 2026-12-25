// Annotations of one thread: kept in the thread's plugin metadata on the bb
// server, and sent as pills in the thread's composer. A pill in the draft is
// an annotation that waits; deleting the pill takes it out of the message.
import { useCallback, useSyncExternalStore } from "react";
import {
  useComposers,
  useRealtime,
  type ComposerInsertPart,
  type ComposerMention,
  type PluginBrowserBbSdk,
  type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import {
  ANNOTATIONS_CHANGED,
  LIKE_TEXT,
  MENTION_PROVIDER,
  parsePillId,
  pillId,
  pillLabel,
  readAnnotations,
  readChanged,
  readSnapshot,
  type Annotation,
  type AskedQuestion,
  type Changed,
  type NewAnnotation,
  type Closing,
  type ReplacedQuestion,
  type Snapshot,
} from "@/lib/feedback";
import { annotationContract, type AnnotationPatch } from "@/lib/rpc";
import { COMMENT_PILL_ICON, THUMBS_UP_ICON } from "@/components/inbox-icons";

export { describeRegion, LIKE_TEXT, type Annotation, type Region } from "@/lib/feedback";

export async function readThreadAnnotations(sdk: PluginBrowserBbSdk, threadId: string): Promise<Annotation[]> {
  return readAnnotations(await sdk.threads.getPluginMetadata({ threadId }));
}

/** The plugin's id: bb's build puts it here. A pill's icon is looked up under it. */
declare const __BB_PLUGIN_ID__: string;

/** The annotation id of one of this plugin's pills in a thread's draft, or null. */
function pillAnnotation(mention: ComposerMention, threadId: string): string | null {
  if (mention.kind !== "plugin" || mention.provider !== MENTION_PROVIDER) return null;
  const parsed = parsePillId(mention.id);
  return parsed?.threadId === threadId ? parsed.annotationId : null;
}

/** The ids of the annotations whose pills are in the composer's draft. */
export function pendingIds(composer: PluginComposerApi | null, threadId: string): Set<string> {
  const ids = new Set<string>();
  for (const mention of composer?.draft.mentions ?? []) {
    const id = pillAnnotation(mention, threadId);
    if (id !== null) ids.add(id);
  }
  return ids;
}

/** The thread's own composer on screen, or null. The calling component re-renders when its draft changes. */
export function useThreadComposer(threadId: string | null): PluginComposerApi | null {
  const composers = useComposers();
  return composers.find((composer) => composer.scope.kind === "thread" && composer.scope.threadId === threadId) ?? null;
}

/** A pill's text and icon when they are not the annotation's own (see pillLabel and pillIcon). */
export type PillLook = { label: string; icon: string };

/** A 👍 shows its thumb; any other comment the speech bubble. */
const pillIcon = (annotation: Annotation) => (annotation.text === LIKE_TEXT ? THUMBS_UP_ICON : COMMENT_PILL_ICON);

/**
 * One list per thread for every view of this window, and the revision it is
 * at. A list goes in only when it is newer than the one there: a write's
 * answer or a read, in whatever order they come back. A thread's list is
 * kept while a view shows it.
 */
type View = { list: Annotation[] | null; replaced: ReplacedQuestion[]; closings: Closing[]; asked: AskedQuestion[]; error: string | null };
type Entry = { sdk: PluginBrowserBbSdk; revision: number; wanted: number; reading: boolean; view: View; listeners: Set<() => void> };
const LOADING: View = { list: null, replaced: [], closings: [], asked: [], error: null };
const NO_THREAD: View = { list: [], replaced: [], closings: [], asked: [], error: null };
const entries = new Map<string, Entry>();

function accept(threadId: string, snapshot: Snapshot) {
  const entry = entries.get(threadId);
  if (!entry || snapshot.revision <= entry.revision) return;
  entry.revision = snapshot.revision;
  entry.view = { list: snapshot.annotations, replaced: snapshot.replaced, closings: snapshot.closings, asked: snapshot.asked, error: null };
  for (const listener of entry.listeners) listener();
}

/** Read the thread until its list is at the newest revision heard of, one read at a time. */
async function read(threadId: string) {
  const entry = entries.get(threadId);
  if (!entry || entry.reading) return;
  entry.reading = true;
  try {
    while (entries.get(threadId) === entry && entry.revision < entry.wanted) {
      const target = entry.wanted;
      const snapshot = readSnapshot(await entry.sdk.threads.getPluginMetadata({ threadId }));
      accept(threadId, snapshot);
      // Read after the signal, so the server has nothing newer: its data was reset.
      if (snapshot.revision < target) throw new Error("This thread's comments went back to an older state. Reload the page.");
    }
  } catch (cause) {
    entry.view = { ...entry.view, error: String(cause) };
    for (const listener of entry.listeners) listener();
  } finally {
    entry.reading = false;
  }
}

function watch(sdk: PluginBrowserBbSdk, threadId: string, listener: () => void) {
  let entry = entries.get(threadId);
  if (!entry) {
    entry = { sdk, revision: -1, wanted: 0, reading: false, view: LOADING, listeners: new Set() };
    entries.set(threadId, entry);
  }
  entry.listeners.add(listener);
  void read(threadId);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0 && entries.get(threadId) === entry) entries.delete(threadId);
  };
}

function heard({ threadId, revision }: Changed) {
  const entry = entries.get(threadId);
  if (!entry || revision <= entry.wanted) return;
  entry.wanted = revision;
  void read(threadId);
}

/** Keep a new annotation and put its pill at the end of the draft. */
export async function comment(
  sdk: PluginBrowserBbSdk,
  composer: PluginComposerApi,
  threadId: string,
  input: NewAnnotation,
  look?: PillLook,
): Promise<Annotation> {
  const { annotation, snapshot } = await sdk.plugins.callRpc({
    pluginId: __BB_PLUGIN_ID__,
    method: "add",
    input: { threadId, annotation: input },
    outputSchema: annotationContract.add.output,
  });
  // The views take the new list at once, so the highlight comes with the pill.
  accept(threadId, snapshot);
  const id = pillId(threadId, annotation.id);
  const lead = composer.draft.text === "" || /\s$/.test(composer.draft.text) ? [] : [" "];
  // Only a full mention carries an icon; insert places it, so its range is a stub.
  const pill: ComposerInsertPart = {
    kind: "plugin",
    pluginId: __BB_PLUGIN_ID__,
    provider: MENTION_PROVIDER,
    id,
    label: look?.label ?? pillLabel(annotation),
    icon: look?.icon ?? pillIcon(annotation),
    from: 0,
    to: 0,
  };
  composer.insert([...lead, pill, " "], { at: "end" });
  return annotation;
}

/** Give an annotation's pill in the draft another icon; its text and place stay. */
export function restyle(composer: PluginComposerApi, threadId: string, id: string, icon: string) {
  composer.replace((current) => ({
    text: current.text,
    mentions: current.mentions.map((mention) =>
      pillAnnotation(mention, threadId) === id && mention.kind === "plugin" ? { ...mention, icon } : mention,
    ),
  }));
}

/** Change an annotation's comment, or an answer's picks and own text; its pill stays as it is. */
export async function update(sdk: PluginBrowserBbSdk, threadId: string, id: string, patch: AnnotationPatch) {
  accept(threadId, await sdk.plugins.callRpc({ pluginId: __BB_PLUGIN_ID__, method: "update", outputSchema: annotationContract.update.output, input: { threadId, id, patch } }));
}

/**
 * Take an annotation out: the thread forgets it, then its pill and the space
 * after it leave the draft. True when the thread keeps it after all: a card's
 * answer the agent already has.
 */
export async function uncomment(sdk: PluginBrowserBbSdk, composer: PluginComposerApi | null, threadId: string, id: string): Promise<boolean> {
  const snapshot = await sdk.plugins.callRpc({ pluginId: __BB_PLUGIN_ID__, method: "remove", outputSchema: annotationContract.remove.output, input: { threadId, id } });
  accept(threadId, snapshot);
  composer?.replace((current) => {
    const target = current.mentions.find((mention) => pillAnnotation(mention, threadId) === id);
    if (!target) return current;
    const end = current.text[target.to] === " " ? target.to + 1 : target.to;
    const removed = end - target.from;
    return {
      text: current.text.slice(0, target.from) + current.text.slice(end),
      mentions: current.mentions
        .filter((mention) => mention !== target)
        .map((mention) => (mention.from >= end ? { ...mention, from: mention.from - removed, to: mention.to - removed } : mention)),
    };
  });
  return snapshot.annotations.some((item) => item.id === id);
}

/** Calls back on a write of any thread's data, with that thread's id and the revision it reached. */
export function useAnnotationsChange(onChange: (changed: Changed) => void) {
  useRealtime(ANNOTATIONS_CHANGED, (payload) => {
    const changed = readChanged(payload);
    if (changed) onChange(changed);
  });
}

/**
 * Every annotation the thread keeps, waiting or sent, null while loading; the
 * questions the agent asked, and those asked again later. Every view of a
 * thread shares one list.
 */
export function useAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null): View {
  const subscribe = useCallback((listener: () => void) => (threadId === null ? () => {} : watch(sdk, threadId, listener)), [sdk, threadId]);
  const view = useSyncExternalStore(subscribe, () => (threadId === null ? NO_THREAD : (entries.get(threadId)?.view ?? LOADING)));
  useAnnotationsChange(heard);
  return view;
}

/** The thread's annotations whose pills wait in its composer, and that composer. */
export function usePendingAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null) {
  const { list } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const ids = threadId === null ? new Set<string>() : pendingIds(composer, threadId);
  return { pending: (list ?? []).filter((annotation) => ids.has(annotation.id)), composer, list };
}
