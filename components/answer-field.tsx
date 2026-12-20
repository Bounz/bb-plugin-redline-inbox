// The field on a card for the user's own words. It grows with its text, so
// nothing is cut off. On a touch screen its text is 16px: an iPhone zooms the
// page into a field with smaller text, and the page stays shifted.
import { useLayoutEffect, useRef, type ComponentProps } from "react";

export function AnswerField(props: Omit<ComponentProps<"textarea">, "ref" | "rows" | "className">) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    // scrollHeight has no borders in it, and the height does.
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, [props.value]);
  return (
    <textarea
      {...props}
      ref={field}
      rows={1}
      className="min-w-0 flex-1 resize-none rounded-md border border-input bg-background p-2 text-sm pointer-coarse:text-base"
    />
  );
}
