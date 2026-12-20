// The script put into an annotated HTML page: it reports text selections and
// clicks on painted annotations to bb, and paints the annotations it is sent. Kept apart from React so it can be
// tested on its own.
import { HIGHLIGHT_NAME, highlightCss, quoteTools, selectionCss } from "@/lib/highlight";

export const TAG = "bb-inbox";

export type BridgeMessage =
  | { source: typeof TAG; type: "ready" }
  | { source: typeof TAG; type: "selection"; quote: string; occurrence: number; left: number; top: number; bottom: number }
  /** A click that leaves no selection and is not on an annotation. */
  | { source: typeof TAG; type: "click-away" }
  /** A click on the painted annotation with this index in the last paint. */
  | { source: typeof TAG; type: "open"; index: number; left: number; bottom: number };

const BRIDGE = `<script>(function () {
  var tools = (${quoteTools.toString()})();
  var paintQuotes = tools.paintQuotes;
  var quoteOccurrence = tools.quoteOccurrence;
  var rangeIndexAt = tools.rangeIndexAt;
  var quotes = [];
  var ranges = [];
  function paint() { ranges = paintQuotes(document.body, quotes, ${JSON.stringify(HIGHLIGHT_NAME)}); }
  function send(message) { message.source = ${JSON.stringify(TAG)}; parent.postMessage(message, "*"); }
  document.addEventListener("DOMContentLoaded", function () {
    var style = document.createElement("style");
    style.textContent = ${JSON.stringify(highlightCss(HIGHLIGHT_NAME) + selectionCss(""))};
    document.head.appendChild(style);
    paint();
    send({ type: "ready" });
  });
  // A selection goes out once: on mouseup, or, where no mouseup follows (a
  // phone's long press and its handles), once it has not changed for a while
  // with no finger or button down.
  var lastSent = "";
  var down = false;
  var settle = 0;
  function sendSelection() {
    var selection = getSelection();
    var quote = selection && !selection.isCollapsed ? selection.toString().trim() : "";
    if (!quote) return false;
    var range = selection.getRangeAt(0);
    var rect = range.getBoundingClientRect();
    var occurrence = quoteOccurrence(document.body, range, quote);
    var key = quote + "|" + occurrence + "|" + Math.round(rect.left) + "|" + Math.round(rect.top);
    if (key !== lastSent) {
      lastSent = key;
      send({ type: "selection", quote: quote, occurrence: occurrence, left: rect.left, top: rect.top, bottom: rect.bottom });
    }
    return true;
  }
  // Mouse events only: a phone sends them for a tap, never for the long press
  // that selects, so a held finger cannot leave "down" stuck.
  document.addEventListener("mousedown", function () { down = true; }, true);
  document.addEventListener("selectionchange", function () {
    clearTimeout(settle);
    settle = setTimeout(function () { if (!down) sendSelection(); }, 300);
  });
  document.addEventListener("mouseup", function (event) {
    down = false;
    if (sendSelection()) return;
    lastSent = "";
    var index = rangeIndexAt(ranges, event.clientX, event.clientY);
    if (index >= 0) send({ type: "open", index: index, left: event.clientX, bottom: event.clientY + 6 });
    else send({ type: "click-away" });
  });
  document.addEventListener("mousemove", function (event) {
    document.documentElement.style.cursor = rangeIndexAt(ranges, event.clientX, event.clientY) >= 0 ? "pointer" : "";
  });
  addEventListener("message", function (event) {
    if (event.source !== parent || !event.data || event.data.source !== ${JSON.stringify(TAG)}) return;
    if (event.data.type === "paint") { quotes = event.data.quotes; paint(); }
    if (event.data.type === "clear-selection") { var s = getSelection(); if (s) s.removeAllRanges(); lastSent = ""; }
  });
})();</script>`;

/** Put the bridge first in <head>, so it runs before the page's scripts. */
export function withBridge(html: string): string {
  const head = /<head[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + BRIDGE + html.slice(head.index + head[0].length);
  const root = /<html[^>]*>/i.exec(html);
  if (root) return html.slice(0, root.index + root[0].length) + BRIDGE + html.slice(root.index + root[0].length);
  return BRIDGE + html;
}
