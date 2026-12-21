// The thread's open questions above its composer, as in Plannotator Inbox:
// one line, "2 open questions · Holds up 1", and once expanded, the list of
// them. A click on a question scrolls the timeline to its card, so the user
// does not search the history for it.
import { useSdk, type ExperimentalThreadContextSegmentInput, type ExperimentalThreadContextSegmentProps } from "@get-bb/plugin-sdk/app";
import { AskTag } from "@/components/inbox-page";
import { pendingIds, useAnnotations, useThreadComposer } from "@/lib/annotations";
import { openQuestions, type AskedQuestion } from "@/lib/feedback";
import { questionCard, showCard } from "@/components/timeline-highlights";

/** The questions of the thread with no answer sent, oldest first, and which of them have an answer waiting in the draft. */
function useOpenQuestions(threadId: string) {
  const sdk = useSdk();
  const { list, asked } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const waiting = pendingIds(composer, threadId);
  const open = list === null ? [] : openQuestions(asked, list).sort((a, b) => a.at - b.at);
  const inMessage = new Set(
    (list ?? []).filter((annotation) => annotation.card && waiting.has(annotation.id)).map((annotation) => annotation.question),
  );
  return { open, inMessage };
}

export const useOpenQuestionsVisible = ({ threadId }: ExperimentalThreadContextSegmentInput) => useOpenQuestions(threadId).open.length > 0;

const plain = (text: string) => text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

export function OpenQuestionsSummary({ threadId, isExpanded, onToggle, toggleRef }: ExperimentalThreadContextSegmentProps) {
  const { open } = useOpenQuestions(threadId);
  if (open.length === 0) return null;
  const holding = open.filter((question) => question.holdsUp).length;
  return (
    <button
      ref={toggleRef}
      type="button"
      aria-expanded={isExpanded}
      className="inline-flex min-w-0 items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
      onClick={onToggle}
    >
      <AskTag count={open.length} />
      <span className="truncate whitespace-nowrap">
        {open.length === 1 ? "open question" : "open questions"}
        {holding > 0 && <span className="font-medium text-amber-800 dark:text-amber-500"> · Holds up {holding}</span>}
      </span>
    </button>
  );
}

function QuestionRow({ number, question, inMessage, onOpen }: { number: number; question: AskedQuestion; inMessage: boolean; onOpen: () => void }) {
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
          <span className="line-clamp-2 text-sm text-foreground">{plain(question.question)}</span>
          {(question.holdsUp || inMessage) && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs">
              {question.holdsUp && (
                <span className="min-w-0 truncate text-amber-800 dark:text-amber-500">
                  <span className="font-semibold">Holds up</span> {plain(question.holdsUp)}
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
  const { open, inMessage } = useOpenQuestions(threadId);
  if (!isExpanded || open.length === 0) return null;
  return (
    <ul className="space-y-0.5 px-1 pb-1">
      {open.map((question, index) => (
        <QuestionRow
          key={`${question.item ?? ""}#${question.question}`}
          number={index + 1}
          question={question}
          inMessage={inMessage.has(question.question)}
          onOpen={() => {
            // The open list would cover the card.
            onToggle();
            void showCard(threadId, questionCard(question));
          }}
        />
      ))}
    </ul>
  );
}
