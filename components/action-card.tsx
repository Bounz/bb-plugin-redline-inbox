// An action item in an agent reply, drawn as a card: what to do, why, an Open
// button for its place, and Done, Can't do it (with a reason) and Skip. Like a
// question card, the answer is one pill in the thread's composer and goes to
// the agent with the user's next message.
import { useState, type ReactNode } from "react";
import {
  Markdown,
  type ExperimentalCodeFenceRendererProps,
} from "@get-bb/plugin-sdk/app";
import { AnswerField } from "@/components/answer-field";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { answeredBy, CLOSED_STATUS, ClosingNote, HoldsUp, useCardAnswer } from "@/components/question-card";
import { parseAction, type Action } from "@/lib/action";
import { answerKey, type Question } from "@/lib/question";

/** The one pick of an action item's card. */
export const DONE = "Done";

/** What an action card shows of its answer, and how it takes a new one. */
export type ActionAnswer = {
  done: boolean;
  /** Why the user can't do it; empty unless they said so. */
  reason: string;
  locked: boolean;
  skipped: boolean;
  canAnswer: boolean;
  status: string;
  /** The status reads as answered. */
  answered: boolean;
  error: string | null;
  markDone: () => void;
  cantDo: (reason: string) => void;
  /**
   * The reason goes with a button, not when the field loses focus: for an
   * answer that goes out at once and cannot change.
   */
  reasonButton?: boolean;
};

export function ActionView({
  cardKey,
  action,
  answer,
  footer,
  note,
}: {
  cardKey: string;
  action: Action;
  answer: ActionAnswer;
  footer?: ReactNode;
  /** A line under the card's text: what the agent said when it closed the card. */
  note?: ReactNode;
}) {
  // The reason as typed, and whether its field is open.
  const [reason, setReason] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const text = reason ?? answer.reason;
  const disabled = !answer.canAnswer || answer.locked;
  const url =
    action.where && /^https?:\/\//.test(action.where) ? action.where : null;
  const showReason = !answer.locked && (writing || text !== "");

  return (
    <section
      data-inbox-card={cardKey}
      data-inbox-question={action.order}
      className="not-prose my-3 space-y-3 rounded-2xl bg-muted/60 p-5"
    >
      <header className="space-y-1.5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 font-semibold [&_*]:text-lg [&_*]:leading-snug">
            <Markdown content={action.order} />
          </div>
          <span
            className={`shrink-0 pt-1 text-xs ${answer.answered ? "text-green-700 dark:text-green-500" : "text-muted-foreground"}`}
          >
            {answer.status}
          </span>
        </div>
        {action.why && (
          <div className="text-sm text-muted-foreground">
            <Markdown content={action.why} />
          </div>
        )}
        {action.where && !url && (
          <p className="text-sm">
            <span className="font-semibold">Where:</span> {action.where}
          </p>
        )}
        {action.holdsUp && <HoldsUp work={action.holdsUp} />}
      </header>
      {note}
      {answer.locked && answer.reason !== "" && (
        <p className="whitespace-pre-wrap border-t border-border pt-3 text-sm">
          <span className="font-semibold">Can't do it:</span> {answer.reason}
        </p>
      )}
      {(url || !answer.locked) && (
        <div
          className={`flex flex-wrap items-center gap-2 ${answer.locked && answer.reason === "" ? "" : "border-t border-border pt-3"}`}
        >
          {url && (
            <Button asChild variant="outline" size="sm">
              <a href={url} target="_blank" rel="noreferrer">
                Open
                <Icon name="ExternalLink" className="size-3.5" />
              </a>
            </Button>
          )}
          {!answer.locked && (
            <>
              <Button
                size="sm"
                variant={answer.done ? "default" : "outline"}
                aria-pressed={answer.done}
                disabled={disabled}
                onClick={answer.markDone}
              >
                <Icon name="Check" className="size-3.5" />
                {DONE}
              </Button>
              <Button
                size="sm"
                variant={showReason ? "secondary" : "outline"}
                disabled={disabled}
                onClick={() => setWriting(true)}
              >
                Can't do it
              </Button>
              {footer}
            </>
          )}
        </div>
      )}
      {showReason && (
        <div className="flex items-end gap-1.5">
          <AnswerField
            autoFocus={writing && text === ""}
            placeholder="Why you can't do it"
            disabled={disabled}
            value={text}
            onChange={(event) => setReason(event.target.value)}
            onBlur={() => {
              if (answer.reasonButton) return;
              if (reason !== null && reason !== answer.reason)
                answer.cantDo(reason);
              setReason(null);
              setWriting(false);
            }}
          />
          {answer.reasonButton && (
            <Button
              size="sm"
              disabled={disabled || text.trim() === ""}
              onClick={() => answer.cantDo(text.trim())}
            >
              Send
            </Button>
          )}
        </div>
      )}
      {answer.error && (
        <p className="text-xs text-destructive">{answer.error}</p>
      )}
    </section>
  );
}

function Card({
  message,
  cardKey,
  action,
}: {
  message: ExperimentalCodeFenceRendererProps["message"];
  cardKey: string;
  action: Action;
}) {
  // The card keeps its answer as a question card does: "Done" is its one pick.
  const item: Question = {
    question: action.order,
    context: "",
    choices: [{ label: DONE, description: "" }],
    multiSelect: false,
    recommended: [],
    replaces: [],
  };
  const answer = useCardAnswer(message, cardKey, item, true);
  if (answer.loading)
    return <div className="h-24 animate-pulse rounded-2xl bg-muted" />;
  const done = answer.picked.has(DONE);
  const status = answer.closed
    ? answer.closing
      ? CLOSED_STATUS[answer.closing.how]
      : "Asked again below"
    : answer.queued
      ? "In a queued message"
    : answer.locked
      ? answer.skipped
        ? "Skipped"
        : done
          ? "Done"
          : "Can't do it"
      : answer.pill
        ? `${answer.pill} · in message`
        : answer.canAnswer
          ? "To do"
          : answer.error
            ? ""
            : "Open the thread's composer to answer";
  return (
    <ActionView
      cardKey={cardKey}
      action={action}
      answer={{
        done,
        reason: answer.own,
        locked: answer.locked,
        skipped: answer.skipped,
        canAnswer: answer.canAnswer,
        status,
        answered: answer.locked && (done || (answer.closed && answeredBy(answer.closing))),
        error: answer.error,
        markDone: () => answer.set(done ? [] : [DONE], ""),
        cantDo: (reason) => answer.set([], reason),
      }}
      note={answer.closing && <ClosingNote closing={answer.closing} kept={!answer.closed && !answer.locked} />}
      footer={
        <Button
          size="sm"
          variant={answer.skipped ? "secondary" : "ghost"}
          disabled={!answer.canAnswer}
          onClick={answer.skip}
        >
          {answer.skipped ? "Undo skip" : "Skip"}
        </Button>
      }
    />
  );
}

export function ActionCard({
  code,
  language,
  status,
  index,
  message,
  Original,
}: ExperimentalCodeFenceRendererProps) {
  if (status === "streaming") return <Original />;
  const action = parseAction(code);
  if ("error" in action) {
    return (
      <div className="space-y-1">
        <Original />
        <p className="text-xs text-destructive">
          Cannot show this action item: {action.error}
        </p>
      </div>
    );
  }
  return (
    <Card
      message={message}
      cardKey={answerKey(message.id, language, index)}
      action={action}
    />
  );
}
