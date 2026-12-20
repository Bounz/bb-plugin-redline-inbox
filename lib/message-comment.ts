// The comment box for agent messages: a new comment on a selection, or an
// existing annotation clicked in the timeline. The selection menu action and
// the timeline highlighter only know where the user is; the box itself is
// drawn by the app overlay, so this store hands the request over.
import { useSyncExternalStore } from "react";
import type { PopoverAnchor } from "@/components/annotate-popover";
import type { Annotation } from "@/lib/annotations";

export type MessageComment = { threadId: string; anchor: PopoverAnchor } & (
  | {
      target: { messageSeq: number; quote: string; rowId: string; occurrence: number };
      /** The selected text, kept yellow while the comment is written. */
      range: Range;
      annotation?: never;
    }
  | { annotation: Annotation; target?: never; range?: never }
);

let current: MessageComment | null = null;
const listeners = new Set<() => void>();

export function openMessageComment(next: MessageComment | null) {
  current = next;
  listeners.forEach((listener) => listener());
}

export function useMessageComment(): MessageComment | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => current,
  );
}
