// The one comment box every surface opens: on a new selection or drawn area,
// and on a click on an existing annotation to change or delete it. Its look
// follows the inline-comments plugin: a borderless field with bb's voice
// input, and a bar under it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { experimental_VoiceInputTextarea as VoiceInputTextarea } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { Annotation } from "@/lib/annotations";

/** Where a box opens: under `top`; the selection toolbar goes over `above`, the top of the selection, when it has one and there is room. */
export type PopoverAnchor = { left: number; top: number; above?: number };

const MARGIN = 8;
const MAX_FIELD_HEIGHT = 180;

export function AnnotatePopover({
  anchor,
  quote,
  initial,
  onSubmit,
  onDelete,
  onCancel,
}: {
  /** Viewport coordinates just under the selection or area. */
  anchor: PopoverAnchor;
  /** The text the comment is on; absent for a drawn area, which shows itself. */
  quote?: string;
  /** An existing annotation to edit; absent for a new one. */
  initial?: Pick<Annotation, "text">;
  /** Saves the comment and closes the box; when it fails, the box stays open with its text. */
  onSubmit: (text: string) => Promise<void>;
  onDelete?: () => Promise<void>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial?.text ?? "");
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const editing = initial !== undefined;
  const canSubmit = !recording && !saving && text.trim() !== "" && (!editing || text !== initial.text);
  const run = (work: () => Promise<void>) => {
    setSaving(true);
    work()
      .catch((cause) => toast.error(String(cause)))
      .finally(() => setSaving(false));
  };
  const submit = () => canSubmit && run(() => onSubmit(text.trim()));

  // Keep the box in the visible part of the screen: on a phone the keyboard
  // covers the bottom of the page without making the page shorter, so the box
  // follows the visual viewport, and moves again when the keyboard opens.
  const [viewport, setViewport] = useState(0);
  useEffect(() => {
    const visual = window.visualViewport!;
    const changed = () => setViewport((count) => count + 1);
    visual.addEventListener("resize", changed);
    visual.addEventListener("scroll", changed);
    return () => {
      visual.removeEventListener("resize", changed);
      visual.removeEventListener("scroll", changed);
    };
  }, []);
  // Its size is known only once it is drawn.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    const visual = window.visualViewport!;
    setPlace({
      left: Math.max(visual.offsetLeft + MARGIN, Math.min(anchor.left, visual.offsetLeft + visual.width - width - MARGIN)),
      top: Math.max(visual.offsetTop + MARGIN, Math.min(anchor.top, visual.offsetTop + visual.height - height - MARGIN)),
    });
  }, [anchor.left, anchor.top, text, viewport]);

  // The field grows with its text up to a few lines, then scrolls.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_FIELD_HEIGHT)}px`;
  }, [text]);

  // The selection menu gives focus back as it closes; take it once, cursor at the end.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const element = field.current;
      element?.focus({ preventScroll: true });
      element?.setSelectionRange(element.value.length, element.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={editing ? "Edit comment" : "Add comment"}
      // bb's voice field for plugins draws its stop square with no fill (bb's own
      // composer fills it): the fill here keeps the stop button from looking empty.
      className="fixed z-50 w-[min(28rem,calc(100vw-1rem))] overflow-hidden rounded-lg border border-border bg-popover text-sm text-popover-foreground shadow-lg [&_[data-icon=Square]]:fill-current"
      style={place ?? { left: anchor.left, top: anchor.top, visibility: "hidden" }}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !recording) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      {quote && (
        <p className="mx-3 mt-2.5 line-clamp-2 break-words border-l-2 border-border pl-2 text-xs leading-5 text-muted-foreground" title={quote}>
          {quote}
        </p>
      )}
      <VoiceInputTextarea
        ref={field}
        aria-label="Comment"
        rows={1}
        maxLength={10000}
        value={text}
        placeholder="Add a comment"
        // 16px on touch: an iPhone zooms the page into a field with smaller text.
        // bb merges its own bottom padding (a row for the voice controls) over
        // ours, so ours is marked important while idle: the field stays one line,
        // with the microphone clear on the right. While recording, bb's row stays.
        className={`block w-full resize-none bg-transparent pl-3 pr-8 pt-2.5 text-sm leading-5 text-foreground pointer-coarse:text-base outline-none placeholder:text-muted-foreground ${
          recording ? "" : "!pb-2.5"
        }`}
        onValueChange={setText}
        onVoiceInputActiveChange={setRecording}
        onKeyDown={(event) => {
          // Enter sends the comment; Shift+Enter starts a new line.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="flex items-center justify-between gap-2 border-t border-border px-1.5 py-1.5">
        {onDelete ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={recording || saving}
            className="h-7 gap-1.5 px-2 text-destructive hover:text-destructive"
            onClick={() => run(onDelete)}
          >
            <Icon name="Trash2" className="size-3.5" aria-hidden />
            Delete
          </Button>
        ) : (
          <span />
        )}
        <div className="flex shrink-0 items-center gap-1">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={!canSubmit} className="h-7 px-2.5" onClick={submit}>
            {editing ? "Save" : "Add"}
          </Button>
        </div>
      </div>
    </div>
  );
}
