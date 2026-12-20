// A link to a file that stands alone in an agent message, as the agent's way
// to hand the file over, looks like a card, as an attachment in Plannotator
// Inbox: an icon or a small picture, the link's text, the kind and the size.
// A link inside a sentence stays a link.
//
// bb has no slot to draw a link, so this only marks bb's own <a> with
// attributes and styles it: a click, its menu and the thread it opens in stay
// bb's. If bb changes its markup, the cards go back to plain links.
import { useEffect } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { dataUrl, IMAGE_EXTENSIONS } from "@/lib/files";

const LINK = '[data-message-column="assistant"] a[href^="file:///"]';
const CARD = "data-inbox-file";
const DETAIL = "data-inbox-file-detail";
const PICTURE = "--inbox-file-picture";

const KINDS: Record<string, string> = { md: "Markdown", htm: "HTML", txt: "Text", jpg: "JPEG" };
const CODE = ["html", "htm", "js", "ts", "tsx", "jsx", "css", "json", "py", "sh", "yml", "yaml"];

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The file a link hands over, or null: not alone in its paragraph or list item, a folder, or a line of a file. */
function handedOver(link: HTMLAnchorElement): { path: string; extension: string } | null {
  const block = link.closest("p, li");
  if (!block || block.textContent?.trim() !== link.textContent?.trim()) return null;
  const url = new URL(link.href);
  const path = decodeURIComponent(url.pathname);
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
  return url.hash === "" && extension ? { path, extension } : null;
}

const icon = (paths: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#737373" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`,
  )}")`;
// Tabler's "code" and "file-text".
const CODE_ICON = icon('<path d="M7 8l-4 4l4 4"/><path d="M17 8l4 4l-4 4"/><path d="M14 4l-4 16"/>');
const TEXT_ICON = icon(
  '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2"/><path d="M9 13h6"/><path d="M9 17h6"/>',
);

const CSS_TEXT = `
a[${CARD}] {
  position: relative; display: block; box-sizing: border-box; width: 100%; max-width: 28rem; margin: 0.25rem 0;
  padding: 0.625rem 0.875rem 0.625rem 3.875rem; border-radius: 0.75rem; background: var(--muted); color: var(--foreground);
  font-size: 0.875rem; font-weight: 500; line-height: 1.25rem; text-decoration: none;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
a[${CARD}]:hover { background: var(--accent); }
a[${CARD}]::before {
  content: ""; position: absolute; left: 0.875rem; top: 50%; width: 2.25rem; height: 2.25rem; transform: translateY(-50%);
  border-radius: 0.5rem; background: var(--background) ${TEXT_ICON} center / 1.125rem no-repeat;
}
a[${CARD}="code"]::before { background-image: ${CODE_ICON}; }
a[${CARD}="picture"]::before { background-image: var(${PICTURE}); background-size: cover; }
a[${CARD}]::after {
  content: attr(${DETAIL}); display: block; overflow: hidden; text-overflow: ellipsis;
  font-size: 0.75rem; font-weight: 400; line-height: 1rem; color: var(--muted-foreground);
}
a[${CARD}] svg[data-icon="ExternalLink"] { display: none; }
ul > li:has(> a[${CARD}], > p > a[${CARD}]) { list-style: none; margin-left: -1.25rem; }
`;

export function FileCards() {
  const sdk = useSdk();
  useEffect(() => {
    // The file each link was last marked for: a link is read again only when it names another one.
    const marked = new Map<HTMLAnchorElement, string>();
    const unmark = (link: HTMLAnchorElement) => {
      marked.delete(link);
      link.removeAttribute(CARD);
      link.removeAttribute(DETAIL);
      link.style.removeProperty(PICTURE);
    };
    const mark = (link: HTMLAnchorElement, path: string, extension: string) => {
      marked.set(link, path);
      const kind = KINDS[extension] ?? extension.toUpperCase();
      link.setAttribute(CARD, CODE.includes(extension) ? "code" : "text");
      link.setAttribute(DETAIL, kind);
      sdk.files.read({ path }).then(
        (file) => {
          if (marked.get(link) !== path) return;
          link.setAttribute(DETAIL, `${kind}, ${size(file.sizeBytes)}`);
          if (!IMAGE_EXTENSIONS.includes(extension)) return;
          link.style.setProperty(PICTURE, `url("${dataUrl(file)}")`);
          link.setAttribute(CARD, "picture");
        },
        (cause) => marked.get(link) === path && link.setAttribute(DETAIL, `${kind}, cannot read it: ${String(cause)}`),
      );
    };
    const scan = () => {
      for (const link of marked.keys()) if (!link.isConnected) marked.delete(link);
      for (const link of Array.from(document.querySelectorAll<HTMLAnchorElement>(LINK))) {
        const file = handedOver(link);
        if (file === null) {
          if (marked.has(link)) unmark(link);
        } else if (marked.get(link) !== file.path) {
          unmark(link);
          mark(link, file.path, file.extension);
        }
      }
    };
    // Once the text rests: while a line is being written, a link at its start stands alone for a moment.
    let timer = 0;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(scan, 150);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    scan();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const link of [...marked.keys()]) unmark(link);
    };
  }, [sdk]);
  return <style>{CSS_TEXT}</style>;
}
