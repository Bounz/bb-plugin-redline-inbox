// A picture whose areas take comments: drag a box over an area to annotate it;
// click a box to change or delete its annotation. The image viewer and the
// picture popup draw it.
import { useRef, useState, type PointerEvent } from "react";
import { FilePopover } from "@/components/file-popover";
import { describeRegion, type Annotation, type Region } from "@/lib/annotations";
import { afterClickAway, type AnnotationActions, type FilePending } from "@/lib/files";

function regionStyle({ x, y, w, h }: Region) {
  return { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` };
}

export function RegionImage({
  src,
  alt,
  className,
  annotations,
  actions,
  pending,
  setPending,
  onTap,
}: {
  src: string;
  alt: string;
  /** The picture's size. */
  className: string;
  annotations: Annotation[];
  /** Null when there is nowhere to keep annotations: no boxes then. */
  actions: AnnotationActions | null;
  pending: FilePending | null;
  setPending: (pending: FilePending | null) => void;
  /** A click on the picture that draws nothing and closes nothing. */
  onTap?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number; closes: boolean } | null>(null);
  const [drawn, setDrawn] = useState<Region | null>(null);

  // Pointer position as fractions of the image box, clamped to it.
  const point = (event: PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  };
  const regionTo = (end: { x: number; y: number }): Region => ({
    x: Math.min(start!.x, end.x),
    y: Math.min(start!.y, end.y),
    w: Math.abs(end.x - start!.x),
    h: Math.abs(end.y - start!.y),
  });
  const draft = start ? drawn : (pending?.target?.region ?? null);

  return (
    <>
      <div
        ref={box}
        // A finger draws too, so it does not scroll here; two fingers still zoom.
        className="relative inline-block touch-pinch-zoom cursor-crosshair select-none"
        onPointerDown={(event) => {
          // A comment being written stays; its box closes it.
          if (event.button !== 0 || afterClickAway(pending)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setStart({ ...point(event), closes: pending !== null });
          setDrawn(null);
          setPending(null);
        }}
        onPointerMove={(event) => start && actions && setDrawn(regionTo(point(event)))}
        onPointerCancel={() => setStart(null)}
        onPointerUp={(event) => {
          if (!start) return;
          const region = regionTo(point(event));
          setStart(null);
          // A click, not a drag: nothing to comment on.
          if (region.w < 0.01 || region.h < 0.01) return start.closes ? undefined : onTap?.();
          if (actions) setPending({ anchor: { left: event.clientX, top: event.clientY + 6 }, target: { quote: describeRegion(region), region } });
        }}
      >
        <img src={src} alt={alt} className={`block ${className}`} draggable={false} />
        {annotations.map((annotation, index) =>
          annotation.region ? (
            <div
              key={annotation.id}
              className="absolute cursor-pointer border-2 border-orange-700 bg-orange-500/15 hover:bg-orange-500/30"
              style={regionStyle(annotation.region)}
              title={annotation.text}
              // A click opens the annotation; it must not start a new box.
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) =>
                actions && !afterClickAway(pending) && setPending({ anchor: { left: event.clientX, top: event.clientY + 6 }, annotation })
              }
            >
              <span className="absolute -left-2 -top-2 flex size-5 items-center justify-center rounded-full bg-orange-700 text-[10px] font-semibold text-white">
                {index + 1}
              </span>
            </div>
          ) : null,
        )}
        {draft && (
          <div className="pointer-events-none absolute border-2 border-dashed border-primary" style={regionStyle(draft)} />
        )}
      </div>
      {pending && actions && (
        <FilePopover
          pending={pending}
          actions={actions}
          onWrite={() => setPending({ ...pending, writing: true })}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}
