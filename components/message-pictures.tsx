// A picture an agent put right in its message opens in the image viewer,
// where an area of it takes a comment; bb's own click only zooms it. Mounted
// in every message and draws nothing: only a component inside the thread can
// open a file beside it.
import { useEffect } from "react";
import { toast } from "sonner";
import { useBbNavigate, useSdk, type ExperimentalMessageMetadataProps } from "@get-bb/plugin-sdk/app";
import { hostOfThread, IMAGE_OPENER, picturePath } from "@/lib/files";

export function MessagePictures({ message: { id, threadId, role } }: ExperimentalMessageMetadataProps) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  useEffect(() => {
    if (role !== "assistant") return;
    const open = async (path: string) => {
      const hostId = await hostOfThread(sdk, threadId);
      const opened = hostId !== undefined && navigate.experimental_openFilePreview({ target: { kind: "host", hostId, path }, location: null, opener: IMAGE_OPENER });
      if (!opened) throw new Error(`Cannot open ${path} here`);
    };
    // Before bb's own click. A picture that is a link stays one, and a card enlarges its own.
    const onClick = (event: MouseEvent) => {
      const path = picturePath(event.target);
      if (path === null || !(event.target instanceof Element)) return;
      if (event.target.closest("a, [data-inbox-card]") || event.target.closest<HTMLElement>("[data-timeline-row-id]")?.dataset.timelineRowId !== id) return;
      event.stopPropagation();
      open(path).catch((cause) => toast.error(String(cause)));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [sdk, navigate, id, threadId, role]);
  return null;
}
