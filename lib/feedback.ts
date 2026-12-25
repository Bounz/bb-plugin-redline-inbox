// What an annotation is and what the agent reads from it. An annotation is
// kept in the thread; it goes to the agent as a pill in the thread's
// composer, so the pills in the draft are what waits to be sent. No React and
// no browser APIs: the server writes the agent's text too.

/** The text of a 👍, as in Plannotator Inbox: an ordinary comment the user can still change. */
export const LIKE_TEXT = "👍 Looks good";

export type Annotation = {
  id: string;
  quote: string;
  /** Which match of quote it is in its message or file (0 is the first); see lib/highlight.ts. */
  occurrence?: number;
  /** The agent message the quote comes from; null for a quote from a file. */
  messageSeq: number | null;
  /** The timeline row of the message text the quote was selected in. */
  rowId?: string;
  /** The file the quote comes from; absent for a quote from a message. */
  file?: string;
  /** An area of an image file, as fractions of its width and height. */
  region?: Region;
  /**
   * An answer to a question card (see answerKey): the card's question, the
   * choices picked, and the user's own answer in `text`.
   */
  card?: string;
  question?: string;
  picks?: string[];
  /** The user chose not to answer the card. */
  skipped?: boolean;
  /** The card is an action item: `question` holds its order, a pick of "Done" says it is done, `text` why it can't be. */
  action?: boolean;
  text: string;
  createdAt: number;
  /** The queued message its pill waits in; absent while it is in the draft and once it is sent. */
  queuedIn?: string;
  /** When its pill went to the agent; absent while it waits. */
  sentAt?: number;
};

/** What the browser says of a new annotation; the server gives it its id and time. */
export type NewAnnotation = Omit<Annotation, "id" | "createdAt" | "queuedIn" | "sentAt">;

export type Region = { x: number; y: number; w: number; h: number };

export const ANNOTATIONS_KEY = "annotations";

/**
 * The number of the thread's last write of this plugin's data. The server
 * adds one on every write, in the same write, so a browser can tell an older
 * list from a newer one, whatever order the answers come in. A thread no
 * write has touched since this key came is at 0.
 */
export const REVISION_KEY = "revision";

/** The thread's annotations and questions as one write left them. */
export type Snapshot = { revision: number; annotations: Annotation[]; replaced: ReplacedQuestion[]; closings: Closing[]; asked: AskedQuestion[] };

export const readRevision = (metadata: Record<string, unknown>): number =>
  typeof metadata[REVISION_KEY] === "number" ? metadata[REVISION_KEY] : 0;

export const readSnapshot = (metadata: Record<string, unknown>): Snapshot => ({
  revision: readRevision(metadata),
  annotations: readAnnotations(metadata),
  replaced: readReplaced(metadata),
  closings: readClosings(metadata),
  asked: readQuestions(metadata),
});

/** The realtime channel the server announces a thread's write on. */
export const ANNOTATIONS_CHANGED = "annotations-changed";
export type Changed = { threadId: string; revision: number };

export function readChanged(payload: unknown): Changed | null {
  const changed = payload as Partial<Changed> | null;
  return typeof changed?.threadId === "string" && typeof changed.revision === "number" ? { threadId: changed.threadId, revision: changed.revision } : null;
}

/**
 * The questions the agent asked in the thread, from every reply: the
 * question's text, when the agent wrote it, when the server saw that turn end,
 * the message it is in, and the work it holds up (older versions kept the
 * turn's end as `at`, and no message or work). The server adds them; an answer
 * sent on the question's own card answers it (see answersQuestion).
 */
export const QUESTIONS_KEY = "questions";
/** `turn`: the turn of its message; bb folds a finished turn's messages but the last, so a jump to its card unfolds the turn. */
export type AskedQuestion = { question: string; at: number; turnEndedAt?: number; item?: string; turn?: string; holdsUp?: string };

export function readQuestions(metadata: Record<string, unknown>): AskedQuestion[] {
  const questions = metadata[QUESTIONS_KEY];
  return Array.isArray(questions) ? (questions as AskedQuestion[]) : [];
}

/**
 * The questions asked again later, in other words (a `Replaces:` line) or in
 * the same ones: the card in that message closes if it has no answer. Older
 * versions kept only the question's text, which closes every card with it.
 */
export const REPLACED_KEY = "replacedQuestions";
export type ReplacedQuestion = { question: string; item?: string };

export function readReplaced(metadata: Record<string, unknown>): ReplacedQuestion[] {
  const replaced = metadata[REPLACED_KEY];
  if (!Array.isArray(replaced)) return [];
  return (replaced as (string | ReplacedQuestion)[]).map((item) => (typeof item === "string" ? { question: item } : item));
}

/**
 * The agent's close blocks, one per block: the message it is in (`by`) and
 * its place among the message's close blocks, the card it names, how it
 * closes and its words; then the card it closed, or why it closed none. A
 * card closes only while it has no answer: one the user put an answer on
 * keeps it.
 */
export const CLOSINGS_KEY = "closings";
export type Closing = {
  by: string;
  index: number;
  card: string;
  how: "withdrawn" | "done" | "answered";
  text: string;
  /** The card it closed: its question, message and turn. */
  question?: string;
  item?: string;
  turn?: string;
  /**
   * No card has its words, several open ones have, or the card it names is
   * closed or answered already (`not-open`: left as it is).
   */
  failed?: "no-card" | "several-cards" | "not-open";
};

export function readClosings(metadata: Record<string, unknown>): Closing[] {
  const closings = metadata[CLOSINGS_KEY];
  return Array.isArray(closings) ? (closings as Closing[]) : [];
}

/**
 * The asked questions with no answer sent on their own card: picked, written
 * or skipped. An answer still in the draft does not count, so the thread
 * keeps waiting until the user sends it. A question kept without its message
 * (version 0.1.0) has no card to answer on and counts as closed.
 */
export function openQuestions(asked: readonly AskedQuestion[], annotations: readonly Annotation[]): AskedQuestion[] {
  return asked.filter((asked) => asked.item !== undefined && !annotations.some((annotation) => annotation.sentAt !== undefined && answersQuestion(annotation, asked)));
}

/** Whether an annotation is the answer on this question's own card: its answer key holds the question's message. */
export const answersQuestion = (annotation: Annotation, { question, item }: AskedQuestion) =>
  item !== undefined && annotation.card?.includes(`item:${item}#`) === true && annotation.question === question;

const DAY = 24 * 60 * 60 * 1000;

/**
 * The annotations worth keeping. A card's answer stays, sent or not, as the card shows it.
 * A sent comment stays a week, so that a message edited after it was sent
 * still finds it. One never sent stays a month: its pill may wait in a draft
 * on another device, and nothing tells the server when a pill is deleted.
 */
export const worthKeeping = (annotation: Annotation, now: number) =>
  annotation.card !== undefined ||
  annotation.queuedIn !== undefined ||
  (annotation.sentAt === undefined ? now - annotation.createdAt < 30 * DAY : now - annotation.sentAt < 7 * DAY);

export function readAnnotations(metadata: Record<string, unknown>): Annotation[] {
  const annotations = metadata[ANNOTATIONS_KEY];
  return Array.isArray(annotations) ? (annotations as Annotation[]) : [];
}

/** The mention provider every annotation's pill belongs to. */
export const MENTION_PROVIDER = "comment";

/**
 * A pill's item id: the thread and the annotation. The server resolves a pill
 * with the item id alone, so it must name the thread the annotation is kept in.
 */
export const pillId = (threadId: string, annotationId: string) => `${threadId}--${annotationId}`;

export function parsePillId(itemId: string): { threadId: string; annotationId: string } | null {
  const at = itemId.indexOf("--");
  return at <= 0 ? null : { threadId: itemId.slice(0, at), annotationId: itemId.slice(at + 2) };
}

const short = (text: string, max: number) => {
  // Markdown marks mean nothing in a pill.
  const flat = text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** What the pill in the composer says. */
export function pillLabel(annotation: Annotation): string {
  if (annotation.region) return `${annotation.file?.split("/").pop() ?? "image"} · area`;
  return short(annotation.quote, 36);
}

const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function describeRegion({ x, y, w, h }: Region): string {
  return `Area: left ${percent(x)}, top ${percent(y)}, width ${percent(w)}, height ${percent(h)}`;
}

/** What the agent reads for one pill: the passage, where it is, and the user's comment. */
export function formatAnnotation(annotation: Annotation): string {
  const comment = annotation.text.trim();
  const remark = comment === "" ? "" : `\n\nTheir comment: ${comment}`;
  if (annotation.card && annotation.action) {
    const item = `the action item "${annotation.question ?? ""}"`;
    if (annotation.skipped) return `The user skips ${item}: they chose not to do it. Carry on without it where you can and say what stays blocked; do not ask for it again unless they bring it up.`;
    if ((annotation.picks ?? []).length > 0) return `The user did ${item}.${remark}`;
    return `The user can't do ${item}. Their reason: ${comment}`;
  }
  if (annotation.card && annotation.skipped)
    return `The user skips your question "${annotation.question ?? ""}": they will not answer it. Do not wait on it; ask again if you still need it.`;
  if (annotation.card) {
    const picks = annotation.picks ?? [];
    return [
      `The user's answer to your question "${annotation.question ?? ""}":`,
      ...(picks.length > 0 ? [`Picked: ${picks.join("; ")}`] : []),
      ...(comment === "" ? [] : [`Their own answer: ${comment}`]),
    ].join("\n");
  }
  if (annotation.region)
    return `The user marked an area of the image \`${annotation.file}\`: ${describeRegion(annotation.region)}.${remark}`;
  const where = annotation.file ? `the file \`${annotation.file}\`` : "your message";
  return `The user quotes ${where}:\n\n${quoted(annotation.quote)}${remark}`;
}
