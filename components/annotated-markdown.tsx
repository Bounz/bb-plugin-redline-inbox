// Markdown you can annotate: select text for the toolbar (copy, comment, 👍),
// click a highlight to change or delete its annotation. The md file viewer
// draws its text with it.
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Markdown } from "@get-bb/plugin-sdk/app";
import { FilePopover } from "@/components/file-popover";
import type { Annotation } from "@/lib/annotations";
import { afterClickAway, type AnnotationActions, type FilePending } from "@/lib/files";
import { HIGHLIGHT_NAME, highlightCss, paintDraft, paintQuotes, quoteOccurrence, rangeIndexAt } from "@/lib/highlight";

export function AnnotatedMarkdown({
  content,
  threadId,
  annotations,
  actions,
  className,
}: {
  content: string;
  /** The thread the file was opened in: its links are read on that thread's machine. */
  threadId: string | null;
  annotations: Annotation[];
  /** Null when there is nowhere to keep annotations: the text is read-only then. */
  actions: AnnotationActions | null;
  className?: string;
}) {
  const body = useRef<HTMLDivElement>(null);
  const ranges = useRef<(Range | null)[]>([]);
  const [pending, setPending] = useState<FilePending | null>(null);
  const [overAnnotation, setOverAnnotation] = useState(false);
  // bb's page has one highlight registry: each annotated text paints under its own name.
  const name = `${HIGHLIGHT_NAME}-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;

  // bb's Markdown can fill in its text after this component renders, so the
  // quotes are painted again whenever the rendered text changes.
  const quotes = JSON.stringify(annotations.map(({ quote, occurrence }) => ({ quote, occurrence })));
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const paint = () => void (ranges.current = paintQuotes(root, JSON.parse(quotes), name));
    paint();
    const observer = new MutationObserver(paint);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [quotes, name, content]);
  useEffect(() => () => void paintQuotes(document, [], name), [name]);

  const draft = pending?.writing ? (pending.range ?? null) : null;
  useEffect(() => {
    paintDraft(draft);
    return () => paintDraft(null);
  }, [draft]);

  /** The comment target for the text selected in the body, or null. */
  const selected = (): FilePending | null => {
    const selection = window.getSelection();
    const quote = selection?.toString().trim() ?? "";
    if (!selection || quote === "" || !body.current?.contains(selection.anchorNode)) return null;
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const occurrence = quoteOccurrence(body.current, range, quote);
    return { anchor: { left: rect.left, top: rect.bottom + 6, above: rect.top }, target: { quote, occurrence }, range };
  };

  // A phone's long press and its handles send no mouseup: the selection is
  // taken once it has not changed for a while with no mouse button down.
  // Mouse events only: a phone sends them for a tap, never for the long press.
  const enabled = actions !== null;
  useEffect(() => {
    if (!enabled) return;
    let down = false;
    let settle = 0;
    const onDown = () => void (down = true);
    const onUp = () => void (down = false);
    const onChange = () => {
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const next = down ? null : selected();
        if (next) setPending((now) => (now?.writing ? now : next));
      }, 300);
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("mouseup", onUp, true);
    document.addEventListener("selectionchange", onChange);
    return () => {
      clearTimeout(settle);
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("mouseup", onUp, true);
      document.removeEventListener("selectionchange", onChange);
    };
  }, [enabled]);

  const onMouseUp = (event: MouseEvent) => {
    if (actions === null || !body.current) return;
    const next = selected();
    if (next) return setPending((now) => (now?.writing ? now : next));
    const index = rangeIndexAt(ranges.current, event.clientX, event.clientY);
    if (index >= 0) setPending({ anchor: { left: event.clientX, top: event.clientY + 12 }, annotation: annotations[index] });
    else setPending(afterClickAway);
  };

  return (
    <>
      <style>{highlightCss(name)}</style>
      <div
        ref={body}
        data-inbox-text=""
        data-inbox-thread={threadId ?? undefined}
        className={`${className ?? ""} ${overAnnotation ? "cursor-pointer" : ""}`}
        onMouseUp={onMouseUp}
        onMouseMove={(event) => setOverAnnotation(rangeIndexAt(ranges.current, event.clientX, event.clientY) >= 0)}
      >
        <Markdown content={content} />
      </div>
      {pending && actions && (
        <FilePopover
          pending={pending}
          actions={actions}
          onWrite={() => setPending((now) => now && { ...now, writing: true })}
          onClose={() => {
            setPending(null);
            window.getSelection()?.removeAllRanges();
          }}
        />
      )}
    </>
  );
}
