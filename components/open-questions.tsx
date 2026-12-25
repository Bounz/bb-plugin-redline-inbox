// The thread's open questions above its composer, as in Plannotator Inbox:
// one line, "2 open questions · Holds up 1", and once expanded, the list of
// them. A click on a question scrolls the timeline to its card, so the user
// does not search the history for it. A question of the thread's task on the
// Agent Backlog board has no card in the timeline: it is first in the list,
// and a click opens its card over the page.
import { useState, type ReactNode } from "react";
import { useSdk, type ExperimentalThreadContextSegmentInput, type ExperimentalThreadContextSegmentProps } from "@get-bb/plugin-sdk/app";
import { BacklogQuestionCard, useThreadQuestion } from "@/components/backlog-question";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AskTag } from "@/components/inbox-page";
import { pendingIds, useAnnotations, useThreadComposer } from "@/lib/annotations";
import { answersQuestion, openQuestions, type AskedQuestion } from "@/lib/feedback";
import { questionCard, showCard } from "@/components/timeline-highlights";
import { SEGMENT_BUTTON } from "@/lib/utils";

/** The questions of the thread with no answer sent, oldest first, and which of them have an answer waiting in the draft. */
function useOpenQuestions(threadId: string) {
  const sdk = useSdk();
  const { list, asked } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const waiting = pendingIds(composer, threadId);
  const open = list === null ? [] : openQuestions(asked, list).sort((a, b) => a.at - b.at);
  const inDraft = (list ?? []).filter((annotation) => annotation.card && waiting.has(annotation.id));
  const inMessage = (question: AskedQuestion) => inDraft.some((annotation) => answersQuestion(annotation, question));
  return { open, inMessage, board: useThreadQuestion(threadId) };
}

const count = ({ open, board }: ReturnType<typeof useOpenQuestions>) => open.length + (board ? 1 : 0);

export const useOpenQuestionsVisible = ({ threadId }: ExperimentalThreadContextSegmentInput) => count(useOpenQuestions(threadId)) > 0;

const plain = (text: string) => text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

export function OpenQuestionsSummary({ threadId, isExpanded, onToggle, toggleRef }: ExperimentalThreadContextSegmentProps) {
  const questions = useOpenQuestions(threadId);
  const total = count(questions);
  if (total === 0) return null;
  const holding = questions.open.filter((question) => question.holdsUp).length;
  return (
    <button
      ref={toggleRef}
      type="button"
      aria-expanded={isExpanded}
      className={SEGMENT_BUTTON}
      onClick={onToggle}
    >
      <AskTag count={total} />
      <span className="truncate whitespace-nowrap">
        {total === 1 ? "open question" : "open questions"}
        {holding > 0 && <span className="font-medium text-amber-800 dark:text-amber-500"> · Holds up {holding}</span>}
      </span>
    </button>
  );
}

function QuestionRow({
  number,
  text,
  tag,
  holdsUp,
  inMessage,
  onOpen,
}: {
  number: number;
  text: string;
  /** A mark before the text: where the question comes from. */
  tag?: ReactNode;
  holdsUp?: string;
  inMessage: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted"
        onClick={onOpen}
      >
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-[11px] text-muted-foreground">
          {number}
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="line-clamp-2 text-sm text-foreground">
            {tag}
            {plain(text)}
          </span>
          {(holdsUp || inMessage) && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs">
              {holdsUp && (
                <span className="min-w-0 truncate text-amber-800 dark:text-amber-500">
                  <span className="font-semibold">Holds up</span> {plain(holdsUp)}
                </span>
              )}
              {inMessage && <span className="text-green-700 dark:text-green-500">Answer in your message</span>}
            </span>
          )}
        </span>
        <svg viewBox="0 0 24 24" className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true">
          <path d="M9 6l6 6l-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </li>
  );
}

export function OpenQuestionsDetails({ threadId, isExpanded, onToggle }: ExperimentalThreadContextSegmentProps) {
  const { open, inMessage, board } = useOpenQuestions(threadId);
  const [boardOpen, setBoardOpen] = useState(false);
  if (!isExpanded || (open.length === 0 && board === null)) return null;
  const first = board ? 2 : 1;
  return (
    <ul className="space-y-0.5 px-1 pb-1">
      {board && (
        <QuestionRow
          number={1}
          // The first paragraph is the question; the rest is its context.
          text={board.question.trim().split(/\n\s*\n/)[0] ?? ""}
          tag={<span className="mr-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">Task</span>}
          inMessage={false}
          onOpen={() => setBoardOpen(true)}
        />
      )}
      {open.map((question, index) => (
        <QuestionRow
          key={`${question.item ?? ""}#${question.question}`}
          number={index + first}
          text={question.question}
          holdsUp={question.holdsUp}
          inMessage={inMessage(question)}
          onOpen={() => {
            // The open list would cover the card.
            onToggle();
            void showCard(threadId, questionCard(question), question.turn);
          }}
        />
      ))}
      {/* It closes by itself once the board takes the answer and drops the question. */}
      <Dialog open={boardOpen && board !== null} onOpenChange={setBoardOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto p-0 sm:max-w-2xl">
          <DialogTitle className="sr-only">Question of the task</DialogTitle>
          {board && <BacklogQuestionCard threadId={threadId} question={board} />}
        </DialogContent>
      </Dialog>
    </ul>
  );
}
