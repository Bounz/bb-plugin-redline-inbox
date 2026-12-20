// Image file. Drag a box over an area to annotate it; click a box to change
// or delete its annotation.
import { useRef, useState, type PointerEvent } from "react";
import type { PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { FilePopover } from "@/components/file-popover";
import { FileState, NoThreadNote } from "@/components/file-state";
import { describeRegion, type Region } from "@/lib/annotations";
import { useFile, useFileAnnotations, type FilePending } from "@/lib/files";

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

function regionStyle({ x, y, w, h }: Region) {
  return { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` };
}

export function ImageFile(props: PluginFileOpenerProps) {
  const { file, error } = useFile(props);
  const { annotations, actions } = useFileAnnotations(props);
  const box = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Region | null>(null);
  const [pending, setPending] = useState<FilePending | null>(null);

  if (error || file === null) return <FileState error={error} />;
  const extension = props.path.split(".").pop()?.toLowerCase() ?? "";
  const mime = file.mimeType ?? MIME_BY_EXTENSION[extension] ?? "image/png";
  const src =
    file.encoding === "base64"
      ? `data:${mime};base64,${file.content}`
      : `data:${mime};charset=utf-8,${encodeURIComponent(file.content)}`;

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

  return (
    <div className="h-full overflow-auto">
      {actions === null && <NoThreadNote />}
      <div className="p-4">
        <div
          ref={box}
          // A finger draws too, so it does not scroll here; two fingers still zoom.
          className="relative inline-block touch-pinch-zoom cursor-crosshair select-none"
          onPointerDown={(event) => {
            if (actions === null || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setPending(null);
            setStart(point(event));
            setDraft(null);
          }}
          onPointerMove={(event) => start && setDraft(regionTo(point(event)))}
          onPointerCancel={() => {
            setStart(null);
            setDraft(null);
          }}
          onPointerUp={(event) => {
            if (!start) return;
            const region = regionTo(point(event));
            setStart(null);
            // A click, not a drag: nothing to comment on.
            if (region.w < 0.01 || region.h < 0.01) return setDraft(null);
            setPending({ anchor: { left: event.clientX, top: event.clientY + 6 }, target: { quote: describeRegion(region), region } });
          }}
        >
          <img src={src} alt={props.path} className="block max-w-full pointer-coarse:max-h-[70dvh]" draggable={false} />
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
                  actions && setPending({ anchor: { left: event.clientX, top: event.clientY + 6 }, annotation })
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
      </div>
      {pending && actions && (
        <FilePopover
          pending={pending}
          actions={actions}
          onWrite={() => setPending((now) => now && { ...now, writing: true })}
          onClose={() => {
            setPending(null);
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}
