// Shared plumbing of the file viewers: read the file, and the thread's
// annotations on it.
import { useEffect, useState } from "react";
import { experimental_useEnvironment, experimental_useThread, useComposer, useSdk, type PluginBrowserBbSdk, type PluginComposerApi, type PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { comment, pendingIds, uncomment, update, useAnnotations, useThreadComposer, type Annotation } from "@/lib/annotations";
import { useInboxPageThread } from "@/components/inbox-page";
import type { PopoverAnchor } from "@/components/annotate-popover";

/** The pictures the image viewer opens; a link to one shows a preview on hover. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

/** The id of the image viewer among the plugin's file openers. */
export const IMAGE_OPENER = "image";

export type LoadedFile = { content: string; encoding: "base64" | "utf8"; mimeType: string | null };

/**
 * Read the opened file. bb gives a workspace file's path relative to the
 * thread's environment, and a thread storage file's path relative to the
 * thread's storage; files.read wants it absolute, so that root completes it.
 */
export function useFile({ path, source }: PluginFileOpenerProps) {
  const sdk = useSdk();
  const environment = experimental_useEnvironment(source.environmentId ?? "");
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const storage = source.kind === "thread-storage";
  const root = environment.environment?.path ?? null;
  const hostId = source.experimental_hostId ?? environment.environment?.hostId;
  const waiting = !storage && !path.startsWith("/") && environment.status === "loading";

  useEffect(() => {
    if (waiting) return;
    const join = (base: string) => `${base.replace(/\/$/, "")}/${path}`;
    const locate = async (): Promise<{ absolute: string; hostId?: string }> => {
      if (path.startsWith("/")) return { absolute: path, hostId };
      if (storage) {
        if (source.threadId === null) throw new Error(`Cannot find the thread of ${path}`);
        const location = await sdk.threads.storageLocation({ threadId: source.threadId });
        return { absolute: join(location.storageRootPath), hostId: location.hostId };
      }
      if (root === null) throw new Error(`Cannot find the folder of ${path}`);
      return { absolute: join(root), hostId };
    };
    locate()
      .then(({ absolute, hostId }) => sdk.files.read({ path: absolute, hostId }))
      .then(
        (result) => setFile({ content: result.content, encoding: result.contentEncoding, mimeType: result.mimeType ?? null }),
        (cause) => setError(String(cause)),
      );
  }, [sdk, path, root, hostId, waiting, storage, source.threadId]);
  return { file, error, hostId };
}

export function fileText(file: LoadedFile): string {
  if (file.encoding === "utf8") return file.content;
  const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** What a file annotation is made from: a quote, or an area of an image. */
export type FileTarget = Pick<Annotation, "quote" | "occurrence" | "region">;

/** The writes on a file's annotations in its thread. */
export type AnnotationActions = {
  add: (target: FileTarget, text: string) => Promise<unknown>;
  update: (id: string, text: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
};

/**
 * Where the comment box is and what it acts on: a new target or an existing
 * annotation. `writing` is set once "Comment" opens the box for a new target.
 */
export type FilePending = { anchor: PopoverAnchor; writing?: boolean; /** The selected text, where the viewer can reach it. */ range?: Range } & (
  | { target: FileTarget; annotation?: never }
  | { annotation: Annotation; target?: never }
);

/** What stays open after a click away from the selection: a comment box, but not the toolbar. */
export const afterClickAway = (pending: FilePending | null): FilePending | null =>
  pending && (pending.annotation || pending.writing) ? pending : null;

/**
 * The annotations on this file whose pills wait in its thread's composer, and
 * the writes on them. The viewer sits in its thread's panel, and bb gives the
 * panel that thread's composer even when the composer is off screen (on a
 * phone the file takes the whole screen): the draft keeps what goes into it.
 * A file opened outside a thread has nowhere to put a pill: `actions` is null then.
 */
export function useFileAnnotations({ path, source }: PluginFileOpenerProps) {
  const sdk = useSdk();
  const pageThread = useInboxPageThread();
  const threadId = source.threadId ?? pageThread;
  // The panel's own composer belongs to the thread even when the chat is off
  // screen (a phone shows the panel in its place); on the Inbox page the panel
  // has none, and the page's chat holds the thread's composer.
  const panelComposer = useComposer();
  const pageComposer = useThreadComposer(threadId);
  const composer =
    threadId !== null && panelComposer.scope.kind === "thread" && panelComposer.scope.threadId === threadId ? panelComposer : pageComposer;
  return { ...useAnnotationsOn(sdk, composer, threadId, path), threadId };
}

/** The annotations on a file whose pills wait in this composer of the thread, and the writes on them. */
export function useAnnotationsOn(sdk: PluginBrowserBbSdk, composer: PluginComposerApi | null, threadId: string | null, path: string) {
  const { list } = useAnnotations(sdk, threadId);
  const ids = threadId === null ? new Set<string>() : pendingIds(composer, threadId);
  const onFile = (list ?? []).filter((annotation) => ids.has(annotation.id) && annotation.file === path);
  const actions: AnnotationActions | null =
    threadId === null || composer === null
      ? null
      : {
          add: (target: FileTarget, text: string) => comment(sdk, composer, threadId, { ...target, text, messageSeq: null, file: path }),
          update: (id: string, text: string) => update(sdk, threadId, id, { text }),
          remove: (id: string) => uncomment(sdk, composer, threadId, id),
        };
  return { annotations: onFile, actions };
}

/** The absolute path of a local picture bb's Markdown drew, or null. bb serves it from /threads/<id>/host-files/<path>. */
export function picturePath(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLImageElement)) return null;
  const { origin, pathname } = new URL(target.src);
  const path = /^\/api\/v1\/threads\/[^/]+\/host-files(\/.+)$/.exec(pathname)?.[1];
  return origin === window.location.origin && path ? decodeURIComponent(path) : null;
}

/** Read a linked file on the machine its thread runs on; with no thread, bb reads on its own machine. */
export async function readLinked(sdk: PluginBrowserBbSdk, threadId: string | null, path: string): Promise<ThreadFile> {
  const environmentId = threadId === null ? null : (await sdk.threads.get({ threadId })).environmentId;
  const hostId = environmentId === null ? undefined : (await sdk.environments.get({ environmentId })).hostId;
  return sdk.files.read({ path, hostId });
}

export type ThreadFile = { content: string; contentEncoding: "base64" | "utf8"; mimeType?: string; sizeBytes: number };

/** A file's content as a data URL, for an <img>. */
export const dataUrl = (file: ThreadFile) =>
  file.contentEncoding === "base64"
    ? `data:${file.mimeType ?? "image/png"};base64,${file.content}`
    : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.content)}`;

/**
 * A file on the machine the thread runs on, read whole. A relative path is
 * taken from the environment's folder. `hostId` and `absolute` say where it
 * is, undefined until the thread's environment loads.
 */
export function useThreadFile(threadId: string, path: string) {
  const sdk = useSdk();
  const thread = experimental_useThread(threadId);
  const environment = experimental_useEnvironment(thread.thread?.environmentId ?? "");
  const hostId = environment.environment?.hostId;
  const root = environment.environment?.path;
  const absolute = path.startsWith("/") ? path : root == null ? undefined : `${root.replace(/\/$/, "")}/${path}`;
  const [file, setFile] = useState<ThreadFile | { error: string } | null>(null);
  useEffect(() => {
    if (absolute === undefined || hostId === undefined) return;
    sdk.files.read({ path: absolute, hostId }).then(
      (read) => setFile(read),
      (cause) => setFile({ error: String(cause) }),
    );
  }, [sdk, absolute, hostId]);
  return { hostId, absolute, file };
}
