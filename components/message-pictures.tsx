// A picture an agent put right in its message opens large over the page, as
// bb's own click does, and an area of it takes a comment. The message's other
// pictures are an arrow away.
import { useEffect, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { RegionImage } from "@/components/region-image";
import { AGENT_TEXT, threadOfLink } from "@/components/timeline-highlights";
import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { useBrowserDimmingModal } from "@/hooks/useBrowserDimmingModal";
import { useThreadComposer } from "@/lib/annotations";
import { picturePath, useAnnotationsOn, type FilePending } from "@/lib/files";

/** An arrow stands beside the picture; on a phone under it, as the picture takes the whole width. */
const ARROW = "top-1/2 -translate-y-1/2 max-md:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-md:top-auto max-md:translate-y-0";

type Picture = { path: string; src: string };
type Opened = { threadId: string; pictures: Picture[]; index: number };

/** The pictures of a message that open here: a picture that is a link stays one, and a question card enlarges its own. */
function picturesOf(message: Element): { image: HTMLImageElement; path: string }[] {
  return Array.from(message.querySelectorAll("img")).flatMap((image) => {
    const path = image.closest("a, [data-inbox-card]") ? null : picturePath(image);
    return path === null ? [] : [{ image, path }];
  });
}

export function MessagePictures() {
  const [opened, setOpened] = useState<Opened | null>(null);
  useEffect(() => {
    // Before bb's own click on the picture.
    const onClick = (event: MouseEvent) => {
      const message = event.target instanceof HTMLImageElement ? event.target.closest(AGENT_TEXT) : null;
      const threadId = message && threadOfLink(message);
      if (!message || !threadId) return;
      const pictures = picturesOf(message);
      const index = pictures.findIndex(({ image }) => image === event.target);
      if (index < 0) return;
      event.stopPropagation();
      setOpened({ threadId, pictures: pictures.map(({ image, path }) => ({ path, src: image.src })), index });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  if (opened === null) return null;
  return <PicturePopup {...opened} onMove={(index) => setOpened({ ...opened, index })} onClose={() => setOpened(null)} />;
}

function PicturePopup({ threadId, pictures, index, onMove, onClose }: Opened & { onMove: (index: number) => void; onClose: () => void }) {
  const { path, src } = pictures[index];
  const { annotations, actions } = useAnnotationsOn(useSdk(), useThreadComposer(threadId), threadId, path);
  const [pending, setPending] = useState<FilePending | null>(null);
  const [fullSize, setFullSize] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  useBrowserDimmingModal(true);

  const move = (step: number) => {
    if (pending !== null || pictures[index + step] === undefined) return;
    setFullSize(false);
    onMove(index + step);
  };

  // Closed, the focus goes back to where it was, such as the composer.
  useEffect(() => {
    const before = document.activeElement;
    return () => void (before instanceof HTMLElement && before.focus({ preventScroll: true }));
  }, []);

  // The keys are the popup's while it is open, and its comment box's while that is.
  useEffect(() => {
    if (pending !== null) return;
    dialog.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") move(-1);
      else if (event.key === "ArrowRight") move(1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  const button = (label: string, icon: IconName, place: string, onClick: () => void, disabled = false) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      disabled={disabled}
      className={`fixed size-11 rounded-full bg-black/45 text-white hover:bg-black/60 hover:text-white disabled:pointer-events-auto ${place}`}
      onClick={onClick}
    >
      <Icon name={icon} className="size-5" />
    </Button>
  );
  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={`Picture ${path.split("/").pop()}`}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex overflow-auto bg-black/70 p-4 outline-none"
      // The comment box keeps the focus, and so its keys, on a click beside it.
      onMouseDown={(event) => pending && event.preventDefault()}
      // A click beside the picture closes the toolbar, then the popup; a comment being written stays.
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        if (pending === null) onClose();
        else if (pending.target && !pending.writing) setPending(null);
      }}
    >
      <div className="m-auto">
        <RegionImage
          key={src}
          src={src}
          alt={path}
          className={fullSize ? "max-w-none" : "max-h-[82dvh] max-w-[calc(100vw-2rem)]"}
          annotations={annotations}
          actions={actions}
          pending={pending}
          setPending={setPending}
          onTap={() => setFullSize(!fullSize)}
        />
      </div>
      {button("Close picture", "X", "right-[max(0.5rem,env(safe-area-inset-right))] top-[max(0.5rem,env(safe-area-inset-top))]", onClose)}
      {pictures.length > 1 && (
        <>
          {button("Previous picture", "ChevronLeft", `left-2 ${ARROW}`, () => move(-1), index === 0)}
          {button("Next picture", "ChevronRight", `right-2 ${ARROW}`, () => move(1), index === pictures.length - 1)}
        </>
      )}
      <p className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-center text-sm text-white max-md:text-xs">
        {[pictures.length > 1 && `${index + 1} / ${pictures.length}`, actions === null ? "Open the thread's composer to comment" : "Drag over an area to comment"]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}
