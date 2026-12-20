// Markdown file rendered by bb's own Markdown. Select text to annotate it;
// click a highlight to change or delete its annotation; click a picture to
// open it in the image viewer, where an area of it takes a comment.
import type { MouseEvent } from "react";
import { useBbNavigate, type PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { AnnotatedMarkdown } from "@/components/annotated-markdown";
import { FileState, NoThreadNote } from "@/components/file-state";
import { fileText, IMAGE_OPENER, useFile, useFileAnnotations } from "@/lib/files";

/** The absolute path of a local picture bb's Markdown drew, or null. bb serves it from /threads/<id>/host-files/<path>. */
function picturePath(target: EventTarget): string | null {
  if (!(target instanceof HTMLImageElement)) return null;
  const { origin, pathname } = new URL(target.src);
  const path = /^\/api\/v1\/threads\/[^/]+\/host-files(\/.+)$/.exec(pathname)?.[1];
  return origin === window.location.origin && path ? decodeURIComponent(path) : null;
}

export function MarkdownFile(props: PluginFileOpenerProps) {
  const navigate = useBbNavigate();
  const { file, error, hostId } = useFile(props);
  const { annotations, actions, threadId } = useFileAnnotations(props);
  if (error || file === null) return <FileState error={error} />;
  // Before bb's own click on a picture, which only zooms it; a picture from the web still does.
  const openPicture = (event: MouseEvent) => {
    const path = picturePath(event.target);
    if (path === null || hostId == null || actions === null) return;
    event.stopPropagation();
    navigate.experimental_openFilePreview({ target: { kind: "host", hostId, path }, location: null, opener: IMAGE_OPENER });
  };
  return (
    <div className="h-full overflow-y-auto" onClickCapture={openPicture}>
      {actions === null && <NoThreadNote />}
      <AnnotatedMarkdown className="px-6 py-4" content={fileText(file)} threadId={threadId} annotations={annotations} actions={actions} />
    </div>
  );
}
