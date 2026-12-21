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
  MENTION_PROVIDER,
  parsePillId,
  pillId,
  pillLabel,
  readAnnotations,
  readReplaced,
  type Annotation,
  type NewAnnotation,
  type ReplacedQuestion,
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
 * Called with each annotation this window adds, as soon as the server keeps
 * it: the lists on screen take it at once, with its pill, and do not wait for
 * the change signal and a second read.
 */
const added = new Set<(threadId: string, annotation: Annotation) => void>();

/** Keep a new annotation and put its pill at the end of the draft. */
export async function comment(
  sdk: PluginBrowserBbSdk,
  composer: PluginComposerApi,
  threadId: string,
  input: NewAnnotation,
  look?: PillLook,
): Promise<Annotation> {
  const annotation = await sdk.plugins.callRpc({
    pluginId: __BB_PLUGIN_ID__,
    method: "add",
    input: { threadId, annotation: input },
    outputSchema: annotationContract.add.output,
  });
  for (const listener of added) listener(threadId, annotation);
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
  await sdk.plugins.callRpc({ pluginId: __BB_PLUGIN_ID__, method: "update", outputSchema: annotationContract.update.output, input: { threadId, id, patch } });
}

/** Take an annotation out: the thread forgets it, then its pill and the space after it leave the draft. */
export async function uncomment(sdk: PluginBrowserBbSdk, composer: PluginComposerApi | null, threadId: string, id: string) {
  await sdk.plugins.callRpc({ pluginId: __BB_PLUGIN_ID__, method: "remove", outputSchema: annotationContract.remove.output, input: { threadId, id } });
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
}

/** Calls back on a change of any thread's annotations, with that thread's id. */
export function useAnnotationsChange(onChange: (threadId: string) => void) {
  useRealtime(ANNOTATIONS_CHANGED, (payload) => typeof payload === "string" && onChange(payload));
}

/**
 * Every annotation the thread keeps, waiting or sent, null while loading; and
 * the questions asked again later.
 */
export function useAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null) {
  const [list, setList] = useState<Annotation[] | null>(null);
  const [replaced, setReplaced] = useState<ReplacedQuestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const refetch = useCallback(() => {
    if (threadId === null) return setList([]);
    sdk.threads.getPluginMetadata({ threadId }).then(
      (metadata) => {
        setList(readAnnotations(metadata));
        setReplaced(readReplaced(metadata));
        setError(null);
      },
      (cause) => setError(String(cause)),
    );
  }, [sdk, threadId]);
  useEffect(refetch, [refetch]);
  useEffect(() => {
    // The server may give a card's new answer the id of its earlier one, in its place.
    const take = (changed: string, annotation: Annotation) =>
      changed === threadId && setList((current) => current && [...current.filter((item) => item.id !== annotation.id), annotation]);
    added.add(take);
    return () => void added.delete(take);
  }, [threadId]);
  useAnnotationsChange((changed) => changed === threadId && refetch());
  return { list, replaced, error };
}

/** The thread's annotations whose pills wait in its composer, and that composer. */
export function usePendingAnnotations(sdk: PluginBrowserBbSdk, threadId: string | null) {
  const { list } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const ids = threadId === null ? new Set<string>() : pendingIds(composer, threadId);
  return { pending: (list ?? []).filter((annotation) => ids.has(annotation.id)), composer, list };
}
