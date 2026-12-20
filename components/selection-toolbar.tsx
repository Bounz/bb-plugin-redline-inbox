// The small bar a new selection or drawn area opens first, as in Plannotator
// Inbox: copy, comment, 👍 or close. "Comment" opens the comment box.
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { CommentIcon, CopyIcon, ThumbsUpIcon } from "@/components/inbox-icons";
import type { PopoverAnchor } from "@/components/annotate-popover";
import { copyText as copy } from "@/lib/copy";

/** The bar's height: one row of 32px buttons, its padding and border. */
const TOOLBAR_HEIGHT = 42;

export function SelectionToolbar({
  anchor,
  copyText,
  onComment,
  onLike,
  onClose,
}: {
  anchor: PopoverAnchor;
  /** Text the copy button puts on the clipboard; absent hides the button. */
  copyText?: string;
  onComment: () => void;
  onLike: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // On the Inbox page bb would take the same key as Back to app.
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 180));
  // Over the selection, as bb's own selection menu; under it when the top of
  // the window is near, and on touch screens, where the system's own menu
  // (Copy, Look Up) stands over the selection.
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const over = anchor.above === undefined || touch ? null : anchor.above - TOOLBAR_HEIGHT - 6;
  // On touch the bar also clears the drop of the selection's end handle.
  const under = anchor.top + (touch ? 12 : 0);
  const top = over !== null && over >= 8 ? over : Math.min(under, window.innerHeight - TOOLBAR_HEIGHT - 6);
  return (
    <div
      className="fixed z-50 flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ left, top }}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {copyText !== undefined && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Copy"
          onClick={() => void copy(copyText).then(onClose)}
        >
          <CopyIcon className="size-4" />
        </Button>
      )}
      <Button variant="ghost" size="icon" className="size-8" aria-label="Comment" onClick={onComment}>
        <CommentIcon className="size-4" />
      </Button>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Looks good" onClick={onLike}>
        <ThumbsUpIcon className="size-4" />
      </Button>
      <div className="mx-0.5 h-5 w-px bg-border" />
      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Close" onClick={onClose}>
        <Icon name="X" className="size-4" />
      </Button>
    </div>
  );
}
