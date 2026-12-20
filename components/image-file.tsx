// Image file in bb's file panel. Drag a box over an area to annotate it; click
// a box to change or delete its annotation.
import { useState } from "react";
import type { PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { FileState, NoThreadNote } from "@/components/file-state";
import { RegionImage } from "@/components/region-image";
import { useFile, useFileAnnotations, type FilePending } from "@/lib/files";

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

export function ImageFile(props: PluginFileOpenerProps) {
  const { file, error } = useFile(props);
  const { annotations, actions } = useFileAnnotations(props);
  const [pending, setPending] = useState<FilePending | null>(null);

  if (error || file === null) return <FileState error={error} />;
  const extension = props.path.split(".").pop()?.toLowerCase() ?? "";
  const mime = file.mimeType ?? MIME_BY_EXTENSION[extension] ?? "image/png";
  const src =
    file.encoding === "base64"
      ? `data:${mime};base64,${file.content}`
      : `data:${mime};charset=utf-8,${encodeURIComponent(file.content)}`;
  return (
    <div className="h-full overflow-auto">
      {actions === null && <NoThreadNote />}
      <div className="p-4">
        <RegionImage
          src={src}
          alt={props.path}
          className="max-w-full pointer-coarse:max-h-[70dvh]"
          annotations={annotations}
          actions={actions}
          pending={pending}
          setPending={setPending}
        />
      </div>
    </div>
  );
}
