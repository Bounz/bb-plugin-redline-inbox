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
  /** When its pill went to the agent; absent while it waits. */
  sentAt?: number;
};

export type Region = { x: number; y: number; w: number; h: number };

export const ANNOTATIONS_KEY = "annotations";

/** The realtime channel the server announces a thread's changed annotations on; the payload is the thread id. */
export const ANNOTATIONS_CHANGED = "annotations-changed";

/**
 * The questions the agent asked in the thread, from every reply: the
 * question's text, when the agent wrote it, and when the server saw that turn
 * end (absent on questions kept by older versions). The server adds them; an
 * answer given after the question was written answers it.
 */
export const QUESTIONS_KEY = "questions";
export type AskedQuestion = { question: string; at: number; turnEndedAt?: number };

export function readQuestions(metadata: Record<string, unknown>): AskedQuestion[] {
  const questions = metadata[QUESTIONS_KEY];
  return Array.isArray(questions) ? (questions as AskedQuestion[]) : [];
}

/**
 * The questions a later question block replaced with its `Replaces:` line, by
 * their text. Their cards close unanswered; asking one again takes it off.
 */
export const REPLACED_KEY = "replacedQuestions";

export function readReplaced(metadata: Record<string, unknown>): string[] {
  const replaced = metadata[REPLACED_KEY];
  return Array.isArray(replaced) ? (replaced as string[]) : [];
}

/**
 * The asked questions with no answer sent since they were asked: picked,
 * written or skipped on a card. An answer still in the draft does not count,
 * so the thread keeps waiting until the user sends it.
 */
export function openQuestions(asked: readonly AskedQuestion[], annotations: readonly Annotation[]): AskedQuestion[] {
  return asked.filter(
    ({ question, at }) => !annotations.some((annotation) => annotation.card && annotation.question === question && annotation.createdAt > at && annotation.sentAt !== undefined),
  );
}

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
