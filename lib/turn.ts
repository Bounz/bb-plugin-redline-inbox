// What a finished turn changes in the cards of a thread: the questions and
// action items its replies ask, the earlier ones they ask again, and the
// ones their close blocks close. No React and no browser APIs: the server
// runs it when a turn ends.
import { closeCard, closesIn, type UserText } from "./close.ts";
import { openQuestions, type Annotation, type AskedQuestion, type Closing, type ReplacedQuestion } from "./feedback.ts";
import { askedIn, replacesQuestion } from "./question.ts";

/** The thread's cards as the plugin keeps them. */
export type Cards = { questions: AskedQuestion[]; replaced: ReplacedQuestion[]; closings: Closing[] };

/** A reply of the turn: its text, when it was written, its message and its turn. */
export type TurnText = { text: string; at: number; item: string; turn: string };

/**
 * The cards after the turn's replies, oldest first, or null when the replies
 * change nothing. A question asked again is kept once, with the time of its
 * latest asking, and its earlier card closes. A close block closes an open
 * card: one with no answer sent, so a card the user put an answer on keeps
 * it. `userTextsSince` reads the user's messages, for a block that quotes them.
 */
export async function settleTurn(
  cards: Cards,
  texts: readonly TurnText[],
  annotations: readonly Annotation[],
  turnEndedAt: number,
  userTextsSince: (since: number) => Promise<UserText[]>,
): Promise<Cards | null> {
  let { questions, replaced } = cards;
  const closings = [...cards.closings];
  // A thread can end twice with no new turn between: its texts count once.
  const last = Math.max(0, ...questions.map(({ at }) => at));
  let changed = false;
  for (const { text, at, item, turn } of texts) {
    // A card this text asked and a close block then closed is not in `questions`, so it does not hold `last` up.
    const settled = (question: string) => closings.some((earlier) => earlier.failed === undefined && earlier.item === item && earlier.question === question);
    const blocks = at > last ? askedIn(text).filter(({ question }) => !settled(question)) : [];
    const asked = blocks.map(({ question }) => question);
    const lines = blocks.flatMap(({ replaces }) => replaces);
    const again = questions.filter(({ question }) => asked.includes(question) || lines.some((line) => replacesQuestion(line, question)));
    questions = [
      ...questions.filter((earlier) => !again.includes(earlier)),
      ...blocks.map(({ question, holdsUp }) => ({ question, at, turnEndedAt, item, turn, ...(holdsUp && { holdsUp }) })),
    ];
    // A card kept without its message closes by its words, so it must not close the new card too.
    replaced = [
      ...replaced.filter((earlier) => earlier.item !== undefined || !asked.includes(earlier.question)),
      ...again
        .filter((earlier) => earlier.item !== undefined || !asked.includes(earlier.question))
        .map((earlier) => ({ question: earlier.question, ...(earlier.item !== undefined && { item: earlier.item }) })),
    ];
    // A closing kept without its card's message names the card by its words, so it must not close the new card either.
    for (const [index, earlier] of closings.entries())
      if (earlier.item === undefined && earlier.question !== undefined && asked.includes(earlier.question)) {
        const { question: _question, turn: _turn, ...rest } = earlier;
        closings[index] = rest;
      }
    changed ||= blocks.length > 0;

    for (const [index, close] of closesIn(text).entries()) {
      if (close === null || closings.some((earlier) => earlier.by === item && earlier.index === index)) continue;
      const open = openQuestions(questions, annotations);
      const quoted = close.how === "answered" && open.length > 0 ? await userTextsSince(Math.min(...open.map((question) => question.at))) : [];
      const notOpen = [
        ...questions.filter((question) => !open.includes(question)).map(({ question }) => question),
        ...replaced.map(({ question }) => question),
        ...closings.flatMap((earlier) => earlier.question ?? []),
      ];
      const result = closeCard(open, close, quoted, notOpen);
      const closing: Closing = { by: item, index, ...close };
      if ("failed" in result) closings.push({ ...closing, failed: result.failed });
      else {
        const { question, item: cardItem, turn: cardTurn } = result.card;
        closings.push({ ...closing, question, ...(cardItem !== undefined && { item: cardItem }), ...(cardTurn !== undefined && { turn: cardTurn }) });
        questions = questions.filter((earlier) => earlier !== result.card);
      }
      changed = true;
    }
  }
  return changed ? { questions, replaced, closings } : null;
}
