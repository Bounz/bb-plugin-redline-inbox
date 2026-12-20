// Paint quotes in a rendered document with the CSS Custom Highlight API: the
// DOM stays as it is, so the same code serves bb's Markdown and an HTML page
// inside a sandboxed iframe.
//
// quoteTools uses no imports and no outer names: the HTML viewer injects its
// source text into the iframe. The minifier renames the helpers inside it
// together, so they may call each other; separate top-level functions could not.
//
// A quote is found by its text and its occurrence: how many matches of the
// same text come before it under the root. Short quotes ("да") match in many
// places, so the text alone is not enough.

export const HIGHLIGHT_NAME = "inbox-annotation";

// Close to Plannotator Inbox: a peach background with an orange underline.
// A highlight cannot move its underline lower, so the underline does not skip
// descenders: skipping them breaks it into pieces.
export const highlightCss = (name: string) =>
  `::highlight(${name}) { background-color: rgb(249 115 22 / 0.16); text-decoration: underline 2px rgb(194 65 12); text-decoration-skip-ink: none; }`;

const YELLOW = "rgb(250 204 21 / 0.45)";

/** The user's selection in text they can comment on, under each of the given selectors ("" is the whole page). */
export const selectionCss = (...scopes: string[]) => `${scopes.map((scope) => `${scope} ::selection`.trim()).join(", ")} { background-color: ${YELLOW}; }`;

const DRAFT_NAME = "inbox-draft";
export const DRAFT_CSS = `::highlight(${DRAFT_NAME}) { background-color: ${YELLOW}; }`;

/**
 * Keep the text a comment is being written on yellow: the browser drops the
 * selection once the comment box takes the focus. One box is open at a time.
 * Null takes the color off.
 */
export function paintDraft(range: Range | null) {
  const registry = CSS.highlights as unknown as Map<string, unknown>;
  if (range === null) registry.delete(DRAFT_NAME);
  else registry.set(DRAFT_NAME, new Highlight(range));
}

/** A quote to find: its text, and which of its matches under the root (0 is the first). */
export type QuoteTarget = { quote: string; occurrence?: number };

/** The quote finders, built in one closure so the HTML viewer can inject them whole. */
export function quoteTools() {
  /**
   * The text under root without whitespace, and for every character of it the
   * text node and offset it came from. A selection across blocks has line
   * breaks the DOM lacks, so whitespace never takes part in a match.
   */
  function flatText(root: Node): { flat: string; nodes: Text[]; offsets: number[] } {
    const doc = root.ownerDocument ?? (root as Document);
    const nodes: Text[] = [];
    const offsets: number[] = [];
    let flat = "";
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      for (let i = 0; i < text.length; i++) {
        if (/\s/.test(text[i])) continue;
        flat += text[i];
        nodes.push(node as Text);
        offsets.push(i);
      }
    }
    return { flat, nodes, offsets };
  }

  /**
   * Which match of quote under root the selected range is: the number of
   * matches that start before the range does. 0 when the quote is not there.
   */
  function quoteOccurrence(root: Node, range: Range, quote: string): number {
    const { flat, nodes, offsets } = flatText(root);
    const needle = quote.replace(/\s+/g, "");
    if (needle === "") return 0;
    let first = 0;
    while (first < nodes.length && range.comparePoint(nodes[first], offsets[first]) < 0) first++;
    let count = 0;
    for (let at = flat.indexOf(needle); at >= 0 && at < first; at = flat.indexOf(needle, at + 1)) count++;
    return count;
  }

  /**
   * Find every quote under root and return, for each quote in order, its range
   * or null when the text is not there. With a name, also paint the ranges
   * under that highlight name; with null, only find them.
   */
  function paintQuotes(root: Node, quotes: readonly QuoteTarget[], name: string | null): (Range | null)[] {
    const registry = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const HighlightClass = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (name !== null && (!registry || !HighlightClass)) return quotes.map(() => null);
    const doc = root.ownerDocument ?? (root as Document);
    const { flat, nodes, offsets } = flatText(root);
    const ranges: (Range | null)[] = [];
    for (const { quote, occurrence = 0 } of quotes) {
      const needle = quote.replace(/\s+/g, "");
      let start = needle === "" ? -1 : flat.indexOf(needle);
      for (let skip = occurrence; skip > 0 && start >= 0; skip--) start = flat.indexOf(needle, start + 1);
      if (start < 0) {
        ranges.push(null);
        continue;
      }
      const end = start + needle.length - 1;
      const range = doc.createRange();
      range.setStart(nodes[start], offsets[start]);
      range.setEnd(nodes[end], offsets[end] + 1);
      ranges.push(range);
    }
    if (name !== null) registry!.set(name, new HighlightClass!(...ranges.filter((range): range is Range => range !== null)));
    return ranges;
  }

  /** The index of the range under a viewport point, or -1. */
  function rangeIndexAt(ranges: readonly (Range | null)[], x: number, y: number): number {
    for (let i = ranges.length - 1; i >= 0; i--) {
      const range = ranges[i];
      if (!range) continue;
      for (const rect of Array.from(range.getClientRects())) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return i;
      }
    }
    return -1;
  }

  return { paintQuotes, quoteOccurrence, rangeIndexAt };
}

export const { paintQuotes, quoteOccurrence, rangeIndexAt } = quoteTools();
