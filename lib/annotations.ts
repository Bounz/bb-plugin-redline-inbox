// Annotations of one thread: kept in the thread's plugin metadata on the bb
// server, and sent as pills in the thread's composer. A pill in the draft is
// an annotation that waits; deleting the pill takes it out of the message.
import { useCallback, useEffect, useState } from "react";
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
  ANNOTATIONS_KEY,
  MENTION_PROVIDER,
  parsePillId,
  pillId,
  pillLabel,
  readAnnotations,
  readReplaced,
  type Annotation,
} from "@/lib/feedback";
import { COMMENT_PILL_ICON, THUMBS_UP_ICON } from "@/components/inbox-icons";

export { describeRegion, LIKE_TEXT, type Annotation, type Region } from "@/lib/feedback";

// Writes in this window tell every reader here to read again; the server
// announces its own writes (a pill sent) on ANNOTATIONS_CHANGED.
const listeners = new Set<(threadId: string) => void>();
const announce = (threadId: string) => listeners.forEach((listener) => listener(threadId));

export async function readThreadAnnotations(sdk: PluginBrowserBbSdk, threadId: string): Promise<Annotation[]> {
  return readAnnotations(await sdk.threads.getPluginMetadata({ threadId }));
}

// Each change reads the whole list and writes it back, so two changes at once
// (a blur in one card and a click in the next) must not overlap, or the later
// write drops the earlier one. One queue per thread runs them in turn.
const queues = new Map<string, Promise<unknown>>();

function change(sdk: PluginBrowserBbSdk, threadId: string, edit: (list: Annotation[]) => Annotation[]): Promise<void> {
  const run = async () => {
    const list = edit(await readThreadAnnotations(sdk, threadId));
    await sdk.threads.updatePluginMetadata({ threadId, set: { [ANNOTATIONS_KEY]: list } });
    announce(threadId);
  };
  const next = (queues.get(threadId) ?? Promise.resolve()).then(run, run);
  queues.set(threadId, next);
  return next;
}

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

/** The plugin's id: bb's build puts it here. A pill's icon is looked up under it. */
declare const __BB_PLUGIN_ID__: string;

/** A pill's text and icon when they are not the annotation's own (see pillLabel and pillIcon). */
export type PillLook = { label: string; icon: string };

/** A 👍 shows its thumb; any other comment the speech bubble. */
const pillIcon = (annotation: Annotation) => (annotation.text === LIKE_TEXT ? THUMBS_UP_ICON : COMMENT_PILL_ICON);

/** Keep a new annotation and put its pill at the end of the draft. */
export async function comment(
  sdk: PluginBrowserBbSdk,
  composer: PluginComposerApi,
  threadId: string,
  input: Omit<Annotation, "id" | "createdAt" | "sentAt">,
  look?: PillLook,
): Promise<Annotation> {
  const annotation: Annotation = { ...input, id: crypto.randomUUID(), createdAt: Date.now() };
  await change(sdk, threadId, (list) => [...list, annotation]);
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

/** Change an answer's picks and own text; its pill stays as it is. */
export async function updateAnswer(sdk: PluginBrowserBbSdk, threadId: string, id: string, patch: Pick<Annotation, "picks" | "text" | "skipped">) {
  await change(sdk, threadId, (list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
}

/** Change an annotation's comment; its pill stays as it is. */
export async function updateComment(sdk: PluginBrowserBbSdk, threadId: string, id: string, text: string) {
  await change(sdk, threadId, (list) => list.map((item) => (item.id === id ? { ...item, text } : item)));
}

/** Take an annotation out: its pill and the space after it leave the draft, and the thread forgets it. */
export async function uncomment(sdk: PluginBrowserBbSdk, composer: PluginComposerApi | null, threadId: string, id: string) {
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
  await change(sdk, threadId, (list) => list.filter((item) => item.id !== id));
}

/** Calls back on any change of this thread's annotations: a write in this window, or a send seen by the server. */
export function useAnnotationsChange(threadId: string | null, onChange: () => void) {
  useEffect(() => {
    const listener = (changed: string) => changed === threadId && onChange();
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, [threadId, onChange]);
  useRealtime(ANNOTATIONS_CHANGED, (payload) => payload === threadId && onChange());
}

/** Calls back on a change of any thread's annotations, with that thread's id. */
export function useAnyAnnotationsChange(onChange: (threadId: string) => void) {
  useEffect(() => {
    listeners.add(onChange);
    return () => void listeners.delete(onChange);
  }, [onChange]);
  useRealtime(ANNOTATIONS_CHANGED, (payload) => typeof payload === "string" && onChange(payload));
}

/**
 * Every annotation the thread keeps, waiting or sent, null while loading; and
 * the questions a later question block replaced.
 */
export function useAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null) {
  const [list, setList] = useState<Annotation[] | null>(null);
  const [replaced, setReplaced] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const refetch = useCallback(() => {
    if (threadId === null) return setList([]);
    sdk.threads.getPluginMetadata({ threadId }).then(
      (metadata) => {
        setList(readAnnotations(metadata));
        setReplaced(readReplaced(metadata));
      },
      (cause) => setError(String(cause)),
    );
  }, [sdk, threadId]);
  useEffect(refetch, [refetch]);
  useAnnotationsChange(threadId, refetch);
  return { list, replaced, error };
}

/** The thread's annotations whose pills wait in its composer, and that composer. */
export function usePendingAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null) {
  const { list } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const ids = threadId === null ? new Set<string>() : pendingIds(composer, threadId);
  return { pending: (list ?? []).filter((annotation) => ids.has(annotation.id)), composer, list };
}
