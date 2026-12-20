// A small preview of a picture under a link to it: a reply links its
// screenshots (a click opens them in "Annotate"), and a hover shows what is
// behind the link without leaving the text. bb draws a local file link as
// <a href="file:///…">; this watches the page for one under the pointer.
import { useEffect, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { threadOfLink } from "@/components/timeline-highlights";
import { IMAGE_EXTENSIONS, readLinked } from "@/lib/files";

const DELAY = 300;
const WIDTH = 280;
const HEIGHT = 200;

// Its height is known only once the picture loads: above the link it hangs from its bottom edge.
type Place = { left: number; top?: number; bottom?: number };
type Shown = { path: string; place: Place; src: string | null; error: string | null };

/** The absolute path of a link to a local picture, or null. */
function picturePath(link: HTMLAnchorElement): string | null {
  const href = link.getAttribute("href") ?? "";
  if (!href.startsWith("file:///")) return null;
  const path = decodeURIComponent(new URL(href).pathname);
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.includes(extension) ? path : null;
}

// Read once per page: a hover over the same link again shows it at once.
const sources = new Map<string, Promise<string>>();

export function LinkPreview() {
  const sdk = useSdk();
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLAnchorElement | null = null;
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setShown(null);
    };
    const over = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a");
      if (!(link instanceof HTMLAnchorElement) || link === current) return;
      const path = picturePath(link);
      if (path === null) return;
      hide();
      current = link;
      timer = window.setTimeout(() => {
        const box = link.getBoundingClientRect();
        // Under the link, or over it when it is near the bottom of the window.
        const below = box.bottom + 6 + HEIGHT <= window.innerHeight;
        const left = Math.max(8, Math.min(box.left, window.innerWidth - WIDTH - 8));
        const place = below ? { left, top: box.bottom + 6 } : { left, bottom: window.innerHeight - box.top + 6 };
        setShown({ path, place, src: null, error: null });
        const threadId = threadOfLink(link);
        const key = `${threadId} ${path}`;
        if (!sources.has(key)) {
          sources.set(
            key,
            readLinked(sdk, threadId, path).then((file) => {
              const mime = file.mimeType ?? `image/${path.split(".").pop()}`;
              return file.contentEncoding === "base64"
                ? `data:${mime};base64,${file.content}`
                : `data:${mime};charset=utf-8,${encodeURIComponent(file.content)}`;
            }),
          );
        }
        sources.get(key)!.then(
          (src) => setShown((now) => (now?.path === path ? { ...now, src } : now)),
          (cause) => {
            sources.delete(key);
            setShown((now) => (now?.path === path ? { ...now, error: String(cause) } : now));
          },
        );
      }, DELAY);
    };
    const out = (event: MouseEvent) => {
      if (current === null) return;
      if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
      if ((event.target as Element | null)?.closest?.("a") === current) hide();
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", out);
    // The preview stays where the link was; a scroll or a click moves on.
    window.addEventListener("scroll", hide, true);
    document.addEventListener("mousedown", hide, true);
    return () => {
      hide();
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", out);
      window.removeEventListener("scroll", hide, true);
      document.removeEventListener("mousedown", hide, true);
    };
  }, [sdk]);

  if (shown === null) return null;
  return (
    <div
      className="pointer-events-none fixed z-50 flex items-center justify-center overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-lg"
      style={{ ...shown.place, maxWidth: WIDTH, maxHeight: HEIGHT }}
    >
      {shown.src ? (
        <img src={shown.src} alt="" className="max-h-[192px] max-w-[272px] rounded object-contain" />
      ) : (
        <p className={`px-2 py-1 text-xs ${shown.error ? "text-destructive" : "text-muted-foreground"}`}>
          {shown.error ?? "Loading…"}
        </p>
      )}
    </div>
  );
}
