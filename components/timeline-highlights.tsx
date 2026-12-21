// Paints the annotations whose pills wait in a composer inside their agent
// messages, opens an annotation on a click on it or on its pill, and shows a
// pointer over one.
//
// bb has no slot to decorate message text, so this reads bb's own timeline
// markup: the two selectors below are the only place that knows it. If bb
// changes them, the highlights stop appearing; annotating and sending do not
// depend on them.
import { useEffect, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { readThreadAnnotations, usePendingAnnotations } from "@/lib/annotations";
import { MENTION_PROVIDER, parsePillId } from "@/lib/feedback";
import { highlightCss, paintQuotes, quoteOccurrence, rangeIndexAt } from "@/lib/highlight";
import { openMessageComment } from "@/lib/message-comment";

const ROW = "[data-timeline-row-id]";
export const AGENT_TEXT = '[data-message-column="assistant"]';

/**
 * Where a selection in an agent message is: its timeline row and which match
 * of quote it is in that row's text. Throws when the selection is not in one.
 */
export function locateSelection(range: Range, quote: string): { rowId: string; occurrence: number } {
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const column = start?.closest(AGENT_TEXT);
  const rowId = column?.closest(ROW)?.getAttribute("data-timeline-row-id");
  if (!column || !rowId) throw new Error("The selection is not in an agent message");
  return { rowId, occurrence: quoteOccurrence(column, range, quote) };
}

/** The agent message text of a timeline row now in the DOM, or null. */
function rowColumn(rowId: string): Element | null {
  return document.querySelector(`${ROW}[data-timeline-row-id="${CSS.escape(rowId)}"] ${AGENT_TEXT}`);
}

/** The thread a link belongs to: of its timeline row, or of the Markdown file it stands in; null elsewhere. */
export const threadOfLink = (link: Element): string | null =>
  link.closest(ROW)?.getAttribute("data-timeline-row-id")?.split(":")[0] ?? link.closest<HTMLElement>("[data-inbox-thread]")?.dataset.inboxThread ?? null;

/** Thread ids of the agent messages now in the DOM. */
function visibleThreads(): string[] {
  const ids = new Set<string>();
  for (const column of Array.from(document.querySelectorAll(AGENT_TEXT))) {
    const row = column.closest(ROW)?.getAttribute("data-timeline-row-id");
    if (row) ids.add(row.split(":")[0]);
  }
  return [...ids];
}

/** Calls back once per animation frame while the DOM keeps changing. */
function useDomTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setTick((value) => value + 1);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return tick;
}

function ThreadHighlights({ threadId, tick }: { threadId: string; tick: number }) {
  const sdk = useSdk();
  const { pending: list } = usePendingAnnotations(sdk, threadId);
  const name = `inbox-thread-${threadId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const ranges = useRef<(Range | null)[]>([]);
  // A card's answer shows on the card itself.
  const onMessages = list.filter((annotation) => annotation.messageSeq !== null && !annotation.card);
  const latest = useRef(onMessages);
  latest.current = onMessages;

  // Each annotation is searched only in the row it was made in, so a quote
  // never matches in another message or in the user's own feedback message.
  useEffect(() => {
    const found = onMessages.map((item) => {
      const column = item.rowId ? rowColumn(item.rowId) : null;
      return column ? paintQuotes(column, [item], null)[0] : null;
    });
    ranges.current = found;
    const registry = CSS.highlights as unknown as Map<string, unknown>;
    registry.set(name, new Highlight(...found.filter((range): range is Range => range !== null)));
    // tick: the timeline DOM changed, so the ranges may point at replaced text.
  }, [tick, JSON.stringify(onMessages), threadId, name]);
  useEffect(() => () => void paintQuotes(document, [], name), [name]);

  useEffect(() => {
    const hit = (event: MouseEvent) => rangeIndexAt(ranges.current, event.clientX, event.clientY);
    const onMove = (event: MouseEvent) => {
      document.documentElement.classList.toggle(`${name}-hover`, hit(event) >= 0);
    };
    const onUp = (event: MouseEvent) => {
      if (!window.getSelection()?.isCollapsed) return;
      const index = hit(event);
      if (index < 0) return;
      const annotation = latest.current[index];
      if (annotation) openMessageComment({ threadId, anchor: { left: event.clientX, top: event.clientY + 12 }, annotation });
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.documentElement.classList.remove(`${name}-hover`);
    };
  }, [name, threadId]);

  return (
    <style>{`${highlightCss(name)} html.${name}-hover ${AGENT_TEXT} { cursor: pointer; }`}</style>
  );
}

/** The pill's annotation, from bb's pill markup: its resource names "<provider>:<item id>". */
function pillTarget(pill: Element): { threadId: string; annotationId: string } | null {
  try {
    const resource = JSON.parse(pill.getAttribute("data-prompt-mention-resource") ?? "null");
    const prefix = `${MENTION_PROVIDER}:`;
    if (resource?.kind !== "plugin" || typeof resource.itemId !== "string" || !resource.itemId.startsWith(prefix)) return null;
    return parsePillId(resource.itemId.slice(prefix.length));
  } catch {
    return null;
  }
}

/** The nearest ancestor that scrolls, or null. */
function scroller(element: Element): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

const cardElement = (key: string) => document.querySelector<HTMLElement>(`[data-inbox-card="${CSS.escape(key)}"]`);

/**
 * The card of an asked question in the timeline, or null while bb has not
 * drawn it: in the message it was asked in when that is known, else the last
 * card with its words.
 */
export const questionCard = ({ question, item }: { question: string; item?: string }) => () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-inbox-question]"))
    .filter((card) => card.dataset.inboxQuestion === question && (item === undefined || card.dataset.inboxCard?.includes(`item:${item}#`)))
    .at(-1) ?? null;

/** Let go of bb's hold on the latest message: it lets go only on a wheel turn. */
const release = (box: HTMLElement) => box.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * At the top of the timeline, wait up to 3 s for bb to load older messages
 * above it: true when the timeline grows.
 */
async function grows(box: HTMLElement): Promise<boolean> {
  const height = box.scrollHeight;
  for (let step = 0; step < 20; step++) {
    await pause(150);
    if (box.scrollHeight !== height) return true;
  }
  return false;
}

/**
 * Scroll the thread's timeline to a question card and outline it for a
 * moment. bb draws only the messages near the view, so the timeline starts at
 * the latest message and goes up a screen at a time until the card is drawn;
 * at the top it waits while bb loads older messages. bb folds a finished
 * turn's messages but the last under its "Worked for" line, so with the card's
 * `turn` the search stops at that line too and unfolds it. bb holds the timeline at the
 * latest message and lets go only on a wheel turn, and it has no scroll API
 * for plugins, so each step sends a wheel event first. If bb changes that,
 * the timeline jumps back and the user is told to scroll up.
 */
export async function showCard(threadId: string, find: () => HTMLElement | null, turn?: string) {
  const folded = () => {
    if (turn === undefined) return null;
    const toggle = document.querySelector(`${ROW}[data-timeline-row-id="${CSS.escape(`${threadId}:${turn}:turn:0`)}"] button`);
    return toggle instanceof HTMLButtonElement && toggle.getAttribute("aria-expanded") === "false" ? toggle : null;
  };
  const reached = () => find() ?? folded();
  const row = document.querySelector(`${ROW}[data-timeline-row-id^="${CSS.escape(`${threadId}:`)}"]`);
  const box = row ? scroller(row) : null;
  if (box && !reached()) {
    release(box);
    box.scrollTop = box.scrollHeight;
    await pause(120);
  }
  for (let step = 0; box && !reached() && step < 50; step++) {
    if (box.scrollTop === 0 && !(await grows(box))) break;
    release(box);
    box.scrollTop -= box.clientHeight;
    await pause(120);
  }
  const fold = find() ? null : folded();
  if (fold) {
    fold.click();
    for (let step = 0; step < 10 && !find(); step++) await pause(100);
  }
  const card = find();
  if (!card || !box) return void toast.info("Scroll up to the question.");
  // An unfolded turn grows the timeline, and bb puts its position back on such a change: center the card until it stays.
  for (let step = 0; step < 5; step++) {
    const off = card.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.clientHeight - card.offsetHeight) / 2;
    if (Math.abs(off) < 4) break;
    release(box);
    box.scrollTop += off;
    await pause(150);
  }
  card.classList.add("ring-2", "ring-green-600");
  setTimeout(() => card.classList.remove("ring-2", "ring-green-600"), 1500);
}

/** A click on one of this plugin's pills in a composer opens its annotation. */
function usePillClicks() {
  const sdk = useSdk();
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const pill = (event.target as Element | null)?.closest?.('[contenteditable="true"] [data-prompt-mention-resource]');
      const target = pill ? pillTarget(pill) : null;
      if (!pill || !target) return;
      event.preventDefault();
      const rect = pill.getBoundingClientRect();
      void readThreadAnnotations(sdk, target.threadId).then((list) => {
        const annotation = list.find((item) => item.id === target.annotationId);
        if (!annotation) return;
        // An answer pill belongs to its card: show the card, where the answer is changed.
        const card = annotation.card;
        if (card) return void showCard(target.threadId, () => cardElement(card), /\|turn:([^|]+)\|/.exec(card)?.[1]);
        openMessageComment({ threadId: target.threadId, anchor: { left: rect.left, top: rect.top - 190 }, annotation });
      });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [sdk]);
}

export function TimelineHighlights() {
  usePillClicks();
  const tick = useDomTick();
  const threads = visibleThreads();
  return (
    <>
      {threads.map((threadId) => (
        <ThreadHighlights key={threadId} threadId={threadId} tick={tick} />
      ))}
    </>
  );
}
