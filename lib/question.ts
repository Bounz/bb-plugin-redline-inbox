// A question the agent writes in its reply as a fenced block, in Plannotator
// Inbox's shape; the app draws it as a card. A pick or the user's own answer
// goes to the agent as a pill in the user's next message. No React and no
// browser APIs: the server tells the agent the format.
import { ACTION_LANGUAGE, parseAction } from "./action.ts";

/** The fence languages the app draws as question cards: one pick, or several. */
export const QUESTION_LANGUAGE = "question";
export const QUESTION_MULTI_LANGUAGE = "question-multi";

export type Choice = { label: string; description: string; image?: string };
export type Question = {
  question: string;
  context: string;
  choices: Choice[];
  multiSelect: boolean;
  /** The labels of the agent's picks: at most one, or several where the user may pick several. */
  recommended: string[];
  /** What waits for this decision, from a `Holds up:` line. */
  holdsUp?: string;
  /** Earlier questions this one asks again, from its `Replaces:` lines. */
  replaces: string[];
};

/** A card's key: one fence of one message. bb keeps index stable while the message streams. */
export const answerKey = (messageId: string, language: string, index: number) => `${messageId}#${language}#${index}`;

const IMAGE = /!\[[^\]]*\]\(([^)\s]+)\)/;

/** The dash between a choice's label and its description: an em dash, or the en dash some writers use. */
const DASH = /\s+[—–]\s+/;

/** "Label — ![alt](path) description": the label, the description, and its first picture. */
export function readChoice(text: string): Choice {
  const [label, ...rest] = text.split(DASH);
  const description = rest.join(" — ");
  const image = IMAGE.exec(description)?.[1];
  return { label: label.trim(), description: description.replace(IMAGE, "").trim(), ...(image ? { image } : {}) };
}

/**
 * The labels a `Recommended:` line names, separated by commas or semicolons;
 * null when some of it is no label. Labels are matched whole, longest first,
 * since a label may hold a comma itself. An agent may copy the whole choice
 * line: a label ends before its dash, as in a choice.
 */
function readPicks(line: string, labels: readonly string[]): string[] | null {
  const longestFirst = [...labels].sort((a, b) => b.length - a.length);
  const picks: string[] = [];
  let rest = line.trim();
  while (rest !== "") {
    const label = longestFirst.find((one) => rest.startsWith(one) && (/^\s*([,;]|$)/.test(rest.slice(one.length)) || rest.slice(one.length).search(DASH) === 0));
    if (label === undefined) return null;
    picks.push(label);
    const after = rest.slice(label.length).trim();
    rest = /^[—–]/.test(after) ? "" : after.replace(/^[,;]\s*/, "");
  }
  return picks;
}

/**
 * Read a question block. The first paragraph is the question, the text after
 * it the context; `- [ ] Label — description` lines are the choices, with
 * indented lines continuing a choice's description; `Recommended: <label>`
 * names the agent's pick, or several in a block that takes several.
 */
export function parseQuestion(code: string, language: string): Question | { error: string } {
  const head: string[] = [];
  const choices: Choice[] = [];
  let recommendedLine = "";
  let holdsUp: string | undefined;
  const replaces: string[] = [];
  for (const line of code.split("\n")) {
    const choice = /^\s*[-*] \[[ xX]?\] (.+)$/.exec(line);
    const pick = /^Recommended:\s*(.+)$/.exec(line.trim());
    const holds = /^Holds up:\s*(.+)$/.exec(line.trim());
    const replaced = /^Replaces:\s*(.+)$/.exec(line.trim());
    const last = choices.at(-1);
    if (choice) choices.push(readChoice(choice[1]));
    else if (pick) recommendedLine = pick[1].trim();
    else if (holds) holdsUp = holds[1].trim();
    else if (replaced) replaces.push(replaced[1].trim());
    else if (last && /^\s+\S/.test(line)) last.description = `${last.description}\n${line.trim()}`.trim();
    else if (!(last && line.trim() === "")) head.push(line);
  }
  const [question = "", ...context] = head.join("\n").trim().split(/\n\s*\n/);
  const labels = choices.map((choice) => choice.label);
  if (question.trim() === "") return { error: "The question has no text" };
  if (choices.length < 2) return { error: "A question needs at least two `- [ ]` choices" };
  if (new Set(labels).size !== labels.length) return { error: "Two choices have the same label" };
  const multiSelect = language === QUESTION_MULTI_LANGUAGE;
  const recommended = readPicks(recommendedLine, labels);
  if (recommended === null) return { error: `Recommended: "${recommendedLine}" does not match the choices` };
  if (recommended.length > 1 && !multiSelect) return { error: "Recommended names several choices, but the user can pick only one" };
  return {
    question: question.trim(),
    context: context.join("\n\n").trim(),
    choices,
    multiSelect,
    recommended,
    ...(holdsUp ? { holdsUp } : {}),
    replaces,
  };
}

/** What the agent is told about question blocks, in every thread. */
export const QUESTION_INSTRUCTIONS = `## Asking the user

To ask the user a decision only they can make, do not use a question tool (AskUserQuestion or similar). Write a fenced block in your reply and go on with your work; nothing waits. The user answers on a card in the thread. Their answers come with their next message as attached passages: the option they picked, or their own answer, each with the question it answers. They may also quote any part of your text with a comment.

\`\`\`${QUESTION_LANGUAGE}
Which layout should the settings page use?

Context in one to three plain sentences: what it affects and why you recommend one.

Holds up: the settings page release

- [ ] Tabs — ![tabs](/abs/path/tabs.png) one tab per section
- [ ] One long page — everything on one scroll

Recommended: Tabs
\`\`\`

- One question per block; several blocks for several questions. Use \`${QUESTION_MULTI_LANGUAGE}\` when the user may pick several choices.
- The first paragraph is the question; the text after it, before the choices, is its context (Markdown).
- Each choice is \`- [ ] Label — description\`; the description may hold one picture \`![alt](absolute path)\` that shows the choice. Indented lines continue the description.
- An optional \`Holds up:\` line says what waits for this decision.
- When you ask again a question that is still open, rephrased or not, add a \`Replaces: <the earlier question>\` line: copy the earlier question's text. Its card closes, so the user does not answer it twice. One line per earlier question.
- If you have a tool that asks the user on a task card (such as backlog_ask), ask there and do not also write a block: the same question in two places gets two answers.
- The user may skip a question: it comes back as skipped. Do not wait on it; ask again if you still need it.
- Keep the choices in their natural order; put your pick on the \`Recommended:\` line, never in a label. In a \`${QUESTION_MULTI_LANGUAGE}\` block it may name several, separated by commas: \`Recommended: Tabs, One long page\`. Do not add an "Other" choice: the user can always write their own answer and comment on any part of the text.`;

/** The questions of a reply's question blocks, in order; a block that does not parse is left out. */
export function questionsIn(text: string): string[] {
  return askedIn(text).map(({ question }) => question);
}

/**
 * The question and action blocks of a reply: each one's question (an action
 * item's order) and the earlier ones it replaces. An action block's own code
 * blocks end its match early; its first lines still hold the order.
 */
export function askedIn(text: string): { question: string; replaces: string[]; holdsUp?: string }[] {
  const fence = new RegExp(`^\`\`\`(${QUESTION_LANGUAGE}|${QUESTION_MULTI_LANGUAGE}|${ACTION_LANGUAGE})\\s*\n([\\s\\S]*?)^\`\`\`\\s*$`, "gm");
  const asked: { question: string; replaces: string[]; holdsUp?: string }[] = [];
  for (const match of text.matchAll(fence)) {
    const item = match[1] === ACTION_LANGUAGE ? parseAction(match[2]) : parseQuestion(match[2], match[1]);
    if (!("error" in item)) asked.push({ question: "order" in item ? item.order : item.question, replaces: item.replaces, ...(item.holdsUp && { holdsUp: item.holdsUp }) });
  }
  return asked;
}

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whether two texts have the same words, case and punctuation aside. */
export const sameWords = (a: string, b: string) => words(a) !== "" && words(a) === words(b);

/** Whether the words of `part`, in order, stand in `whole`, case and punctuation aside. */
export const holdsWords = (whole: string, part: string) => words(part) !== "" && ` ${words(whole)} `.includes(` ${words(part)} `);

/**
 * Whether a `Replaces:` line names a question: its words stand in the
 * question's text. The agent may copy only the start of a long question.
 */
export const replacesQuestion = (line: string, question: string) => holdsWords(question, line);
