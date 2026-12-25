// The agent closes one of its own cards with a fenced block, as Plannotator
// Inbox's supersedes, done and answered_in_reply: the question or action item
// no longer applies, the agent saw the action item done, or the user answered
// in their message. The server closes the card at the end of the turn; the
// app draws the block as one line. No React and no browser APIs.
import type { AskedQuestion, Closing } from "./feedback.ts";
import { holdsWords, sameWords } from "./question.ts";

/** The fence language of a closing. */
export const CLOSE_LANGUAGE = "close";

/** How a card closes: it no longer applies, the agent saw it done, or the user answered in their message. */
export type How = "withdrawn" | "done" | "answered";

const HOW: Record<string, How> = { "No longer applies": "withdrawn", Done: "done", Answered: "answered" };
const HOW_LINE = /^(No longer applies|Done|Answered):\s*(.*)$/;

export type Close = {
  /** The card: its question, or an action item's first line, as the agent copied it. */
  card: string;
  how: How;
  /** Why it no longer applies, what the agent saw, or what the user answered, in the agent's words. */
  text: string;
};

/**
 * Read a close block. The first line names the card; the next says how it
 * closes, with the reason, what the agent saw or what the user answered,
 * which may go on over the lines after it.
 */
export function parseClose(code: string): Close | { error: string } {
  const lines = code.trim().split("\n");
  const card = lines[0]?.trim() ?? "";
  if (card === "" || HOW_LINE.test(card)) return { error: "The first line must name the card" };
  const at = lines.findIndex((line, index) => index > 0 && HOW_LINE.test(line.trim()));
  if (at === -1) return { error: "Say how it closes: `No longer applies:`, `Done:` or `Answered:`" };
  if (lines.slice(1, at).some((line) => line.trim() !== "")) return { error: "The card goes on one line" };
  const [, key, first] = HOW_LINE.exec(lines[at].trim()) ?? [];
  const how = HOW[key];
  const text = [first, ...lines.slice(at + 1)].join("\n").trim();
  if (text === "" && how === "withdrawn") return { error: "Say why it no longer applies" };
  if (text === "" && how === "answered") return { error: "Say what the user answered" };
  return { card, how, text };
}

/** The close blocks of a reply in order, with their place among them; null for one that does not parse. */
export function closesIn(text: string): (Close | null)[] {
  const fence = new RegExp(`^\`\`\`${CLOSE_LANGUAGE}\\s*\n([\\s\\S]*?)^\`\`\`\\s*$`, "gm");
  return Array.from(text.matchAll(fence), (match) => {
    const close = parseClose(match[1]);
    return "error" in close ? null : close;
  });
}

/**
 * Close a card among the open ones: the one whose question the block names.
 * The same words win over words that only stand in a question, across every
 * card of the thread: a card already closed or answered (`notOpen`) is left
 * as it is, as when the agent writes the same block twice, and never passes
 * the block on to another card that holds its words. What it closed, or why
 * it closed nothing.
 */
export function closeCard(
  open: readonly AskedQuestion[],
  close: Close,
  notOpen: readonly string[],
): { card: AskedQuestion } | { failed: NonNullable<Closing["failed"]> } {
  const same = open.filter(({ question }) => sameWords(close.card, question));
  const holding = open.filter(({ question }) => holdsWords(question, close.card));
  const cards = same.length > 0 ? same : notOpen.some((question) => sameWords(close.card, question)) ? [] : holding;
  if (cards.length === 0) return { failed: notOpen.some((question) => holdsWords(question, close.card)) ? "not-open" : "no-card" };
  if (cards.length > 1) return { failed: "several-cards" };
  return { card: cards[0] };
}

/**
 * The closing a card shows: one that closed this question in this card's
 * message. A card asked again with the same words in a later message is a
 * new card.
 */
export const closingOf = (closings: readonly Closing[], question: string, messageId: string): Closing | null =>
  closings.find((closing) => closing.failed === undefined && closing.question === question && messageId.endsWith(`item:${closing.item}`)) ?? null;

/** What the agent is told about closing its cards, in every thread. */
export const CLOSE_INSTRUCTIONS = `## Closing your own cards

When a question or action item you asked in this thread is still open but needs no answer from the user any more, close its card: one fenced block per card, in the reply where you learn it. Otherwise it stays open and keeps the thread waiting on the user.

\`\`\`${CLOSE_LANGUAGE}
Approve the production deploy on Vercel
Done: the deployment shows Ready
\`\`\`

- The first line names the card: copy its question, or the first line of the action item, as in \`Replaces:\`.
- The next line says how it closes:
  - \`No longer applies: <why>\`: you found it already done, or the work changed so it does not matter. The user reads the reason on the card.
  - \`Done: <what you saw>\`: an action item you saw done yourself, such as the deploy you watched turn Ready. Never for what you did not see.
  - \`Answered: <their answer>\`: the user answered it in their message, not on the card. Say what they answered; the card shows it as your words.
- To ask it again in other words, write the new block with a \`Replaces:\` line instead.
- A card the user already put an answer on keeps it, and their answer still comes to you.
- The open card with exactly the words of the first line closes. Without one, the one open card that holds these words closes, unless a card already closed or answered has exactly these words. Otherwise the block closes nothing; when several open cards hold the words, copy more of the question. The user sees which in a line under your reply; you are not told, so copy the words exactly.`;
