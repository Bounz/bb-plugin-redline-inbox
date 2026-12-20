// The comment box for agent messages: a new comment on a selection, or an
// existing annotation clicked in the timeline. The selection menu action and
// the timeline highlighter only know where the user is; the box itself is
// drawn by the app overlay, so this store hands the request over.
import type { PopoverAnchor } from "@/components/annotate-popover";
import type { Annotation } from "@/lib/annotations";
import { overlayStore } from "@/lib/overlay-store";

export type MessageComment = { threadId: string; anchor: PopoverAnchor } & (
  | {
      target: { messageSeq: number; quote: string; rowId: string; occurrence: number };
      /** The selected text, kept yellow while the comment is written. */
      range: Range;
      annotation?: never;
    }
  | { annotation: Annotation; target?: never; range?: never }
);

export const { open: openMessageComment, useCurrent: useMessageComment } = overlayStore<MessageComment>();
