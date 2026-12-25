// A question block in an agent reply, drawn as a card in the timeline: the
// question, each choice with its description and picture, and an "Other"
// answer. Comments go on pieces of its text through bb's selection menu.
// Nothing waits on it: the answer is one pill in the thread's composer and
// goes to the agent with the user's next message.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnswerField } from "@/components/answer-field";
import { Button } from "@/components/ui/button";
import { Markdown, useSdk, type ExperimentalCodeFenceRendererProps } from "@get-bb/plugin-sdk/app";
import { dataUrl, useThreadFile } from "@/lib/files";
import { comment, pendingIds, restyle, uncomment, update, useAnnotations, useThreadComposer } from "@/lib/annotations";
import { ANSWER_ICON, SKIP_ICON } from "@/components/inbox-icons";
import { pillId, type Closing } from "@/lib/feedback";
import { closingOf } from "@/lib/close";
import { openPictures } from "@/lib/pictures";
import { answerKey, parseQuestion, type Choice, type Question } from "@/lib/question";

function ChoiceImage({ threadId, path, label }: { threadId: string; path: string; label: string }) {
  const { file, absolute } = useThreadFile(threadId, path);
  if (file === null || absolute === undefined) return <div className="h-24 animate-pulse rounded-md bg-muted" />;
  if ("error" in file)
    return (
      <p className="text-xs text-destructive">
        Cannot show {path}: {file.error}
      </p>
    );
  const src = dataUrl(file);
  const open = () => openPictures({ threadId, pictures: [{ path: absolute, src }], index: 0 });
  return (
    <button type="button" className="block" onClick={open} aria-label={`Enlarge the picture of ${label}`}>
      <img src={src} alt={label} className="max-h-60 max-w-full rounded-md border border-border object-contain" />
    </button>
  );
}

/**
 * The card's place among the question cards of its message, from 1. A message
 * renders all its cards at once, in order; bb gives the renderer no message text.
 */
function cardNumber(key: string): number {
  // The key ends "#<language>#<index>"; what comes before is the message.
  const prefix = key.slice(0, key.lastIndexOf("#", key.lastIndexOf("#") - 1) + 1);
  const keys = Array.from(document.querySelectorAll<HTMLElement>("[data-inbox-card]"), (card) => card.dataset.inboxCard ?? "");
  return [...new Set(keys.filter((other) => other.startsWith(prefix)))].indexOf(key) + 1;
}

type CardAnswer = { picks: string[]; text: string; skipped: boolean };
const isEmpty = (answer: CardAnswer) => !answer.skipped && answer.picks.length === 0 && answer.text.trim() === "";

/**
 * The user's answer on one card: the picks and their own answer, kept as one
 * annotation with one pill ("Q1", "Q2": the card's place in its message) in the
 * thread's composer. The answer that waits is the one whose pill is in the
 * draft; once it is in a queued message or sent, the card shows it and takes no
 * more changes.
 *
 * A tap shows at once; the writes follow one at a time, and taps made while
 * one is on its way go as one write after it. The card keeps the id of the
 * annotation it made, so a tap before the thread is read again does not make
 * a second pill.
 */
export function useCardAnswer({ threadId, id: messageId }: { threadId: string; id: string }, key: string, item: Question, action = false) {
  const sdk = useSdk();
  const { list, replaced, closings, error } = useAnnotations(sdk, threadId);
  const composer = useThreadComposer(threadId);
  const waitingIds = pendingIds(composer, threadId);
  const answers = (list ?? []).filter((annotation) => annotation.card !== undefined);
  const onCard = answers.filter((annotation) => annotation.card === key);
  const waiting = onCard.find((annotation) => waitingIds.has(annotation.id)) ?? null;
  const sent =
    [...onCard].reverse().find((annotation) => annotation.sentAt !== undefined && !waitingIds.has(annotation.id)) ?? null;
  const queued = waiting === null && sent === null ? (onCard.find((annotation) => annotation.queuedIn !== undefined) ?? null) : null;
  const shown = waiting ?? sent ?? queued;
  const stored: CardAnswer = { picks: shown?.picks ?? [], text: shown?.text ?? "", skipped: shown?.skipped === true };
  const storedKey = JSON.stringify(stored);
  // Asked again later, or closed by the agent: unanswered, it closes, unless an answer already waits.
  const askedAgain = replaced.some((earlier) => earlier.question === item.question && (earlier.item === undefined || messageId.endsWith(`item:${earlier.item}`)));
  const closing = closingOf(closings, item.question, messageId);
  const closed = shown === null && (askedAgain || closing !== null);
  const locked = (waiting === null && shown !== null) || closed;

  const [failure, setFailure] = useState<string | null>(null);
  // The answer as last tapped here; shown until the stored one catches up.
  const [local, setLocal] = useState<CardAnswer | null>(null);
  const [syncing, setSyncing] = useState(false);
  const wanted = useRef<CardAnswer | null>(null);
  const running = useRef(false);
  const latest = useRef({ composer, storedKey });
  latest.current = { composer, storedKey };
  const storedAtEnd = useRef<string | null>(null);

  // The annotation this card's pill stands for. Once its pill has been seen in
  // the draft, its going away means the user deleted the pill.
  const own = useRef<{ id: string; seen: boolean } | null>(null);
  if (waiting) own.current = { id: waiting.id, seen: true };
  else if (own.current?.seen && !running.current) own.current = null;

  // Drop the local answer once the stored one equals it, or changed after the writes ended.
  useEffect(() => {
    if (syncing || local === null) return;
    if (JSON.stringify(local) === storedKey || storedKey !== storedAtEnd.current) setLocal(null);
  }, [syncing, local, storedKey]);

  const write = async (answer: CardAnswer) => {
    const draft = latest.current.composer;
    if (draft === null) throw new Error("Open the thread's composer to answer");
    const id = own.current?.id ?? null;
    if (isEmpty(answer)) {
      // The thread keeps an answer the agent already has, sent from another window: show it.
      if (id !== null && (await uncomment(sdk, draft, threadId, id))) setLocal(null);
      own.current = null;
      return;
    }
    const icon = answer.skipped ? SKIP_ICON : ANSWER_ICON;
    if (id !== null) {
      await update(sdk, threadId, id, answer);
      restyle(draft, threadId, id, icon);
      return;
    }
    const made = await comment(
      sdk,
      draft,
      threadId,
      { card: key, question: item.question, quote: item.question, messageSeq: null, ...answer, ...(action ? { action: true } : {}) },
      { label: `${action ? "Task " : "Q"}${cardNumber(key)}`, icon },
    );
    own.current = { id: made.id, seen: false };
  };

  const change = (picks: string[], text: string, skipped = false) => {
    if (composer === null || list === null || locked) return;
    const answer = { picks, text, skipped };
    setLocal(answer);
    setFailure(null);
    wanted.current = answer;
    if (running.current) return;
    running.current = true;
    setSyncing(true);
    void (async () => {
      try {
        while (wanted.current !== null) {
          const next = wanted.current;
          wanted.current = null;
          await write(next);
        }
      } catch (cause) {
        wanted.current = null;
        setLocal(null);
        setFailure(String(cause));
      } finally {
        running.current = false;
        storedAtEnd.current = latest.current.storedKey;
        setSyncing(false);
      }
    })();
  };
  const { picks, text: ownAnswer, skipped } = local ?? stored;

  return {
    loading: list === null && error === null,
    error: error ?? failure,
    canAnswer: composer !== null && list !== null,
    picked: new Set(picks),
    own: ownAnswer,
    locked,
    closed,
    /** The agent's close block for this card: it closes the card, or shows over the answer the user put on it. */
    closing: askedAgain && closed ? null : closing,
    /** The answer is in a message that waits in bb's queue. */
    queued: queued !== null,
    skipped,
    /** Skip the question, or take the skip back while it waits. A pick or an own answer also takes it back. */
    skip: () => change([], "", !skipped),
    /** The pill's text while the answer waits in the draft. */
    pill: waiting
      ? (composer?.draft.mentions.find((mention) => mention.kind === "plugin" && mention.id === pillId(threadId, waiting.id))
          ?.label ?? null)
      : null,
    pick: (choice: Choice) => {
      const on = picks.includes(choice.label);
      const next = item.multiSelect
        ? on
          ? picks.filter((label) => label !== choice.label)
          : [...picks, choice.label]
        : on
          ? []
          : [choice.label];
      // One answer only: a choice takes the place of the own answer, and the other way round.
      change(next, item.multiSelect ? ownAnswer : "");
    },
    answer: (text: string) => change(item.multiSelect || text.trim() === "" ? picks : [], text),
    /** Set the picks and the own answer at once. */
    set: (next: string[], text: string) => change(next, text),
  };
}

export function QuestionCard({ code, language, status, index, message, Original }: ExperimentalCodeFenceRendererProps) {
  if (status === "streaming") return <Original />;
  const item = parseQuestion(code, language);
  if ("error" in item) {
    return (
      <div className="space-y-1">
        <Original />
        <p className="text-xs text-destructive">Cannot show this question: {item.error}</p>
      </div>
    );
  }
  return <Card message={message} answerId={answerKey(message.id, language, index)} item={item} />;
}

/** The card's state at its top right, as in Plannotator Inbox. */
function status(answer: ReturnType<typeof useCardAnswer>): string {
  if (answer.closed) return answer.closing ? CLOSED_STATUS[answer.closing.how] : "Asked again below";
  if (answer.queued) return "In a queued message";
  if (answer.locked) return answer.skipped ? "Skipped" : "Answered";
  if (answer.pill) return `${answer.pill} · ${answer.skipped ? "skip " : ""}in message`;
  if (answer.canAnswer) return "Open";
  return answer.error ? "" : "Open the thread's composer to answer";
}

function Card({ message, answerId, item }: { message: ExperimentalCodeFenceRendererProps["message"]; answerId: string; item: Question }) {
  const answer = useCardAnswer(message, answerId, item);
  if (answer.loading) return <div className="h-24 animate-pulse rounded-2xl bg-muted" />;
  return (
    <QuestionView
      cardKey={answerId}
      threadId={message.threadId}
      item={item}
      answer={{ ...answer, status: status(answer), done: answer.locked && !answer.skipped && (!answer.closed || answeredBy(answer.closing)) }}
      note={answer.closing && <ClosingNote closing={answer.closing} kept={!answer.closed && !answer.locked} />}
      footer={
        !answer.locked && (
          <button
            type="button"
            disabled={!answer.canAnswer}
            className="text-sm text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
            onClick={answer.skip}
          >
            {answer.skipped ? "Undo skip" : "Skip"}
          </button>
        )
      }
    />
  );
}

/** The status of a card the agent closed. */
export const CLOSED_STATUS: Record<Closing["how"], string> = {
  withdrawn: "No longer applies",
  done: "Agent saw it done",
  answered: "Answered in chat",
};

/** The card closed as done or answered, not set aside. */
export const answeredBy = (closing: Closing | null) => closing !== null && closing.how !== "withdrawn";

const CLOSING_LABEL: Record<Closing["how"], string> = {
  withdrawn: "Agent: no longer applies.",
  done: "Agent saw it done.",
  answered: "Your words in chat:",
};

/**
 * What the agent said when it closed the card: why, what it saw, or the
 * user's words. On a card the user already put an answer on, the card stays
 * as it is and the note says the answer still goes.
 */
export function ClosingNote({ closing, kept }: { closing: Closing; kept: boolean }) {
  return (
    <div className={`border-t border-border pt-3 text-sm ${kept ? "text-amber-800 dark:text-amber-500" : ""}`}>
      <span className="font-semibold">{CLOSING_LABEL[closing.how]}</span>{" "}
      {closing.how === "answered" ? <span className="whitespace-pre-wrap border-l-2 border-border pl-2">{closing.text}</span> : <span className="whitespace-pre-wrap">{closing.text}</span>}
      {kept && <span> Your answer still goes unless you remove its pill.</span>}
    </div>
  );
}

/** The work that waits on a card's answer, from its `Holds up:` line. */
export function HoldsUp({ work }: { work: string }) {
  return (
    <div className="flex items-center gap-1.5 text-sm leading-5">
      <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-amber-700 dark:text-amber-500" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="shrink-0 font-semibold text-amber-800 dark:text-amber-500">Holds up</span>
      <span className="min-w-0 [&_*]:m-0 [&_*]:inline [&_*]:leading-5">
        <Markdown content={work} />
      </span>
    </div>
  );
}

/** What a question card shows of its answer, and how it takes a new one. */
export type AnswerView = {
  picked: Set<string>;
  own: string;
  locked: boolean;
  skipped: boolean;
  canAnswer: boolean;
  /** The text at the top right. */
  status: string;
  /** The status reads as answered. */
  done: boolean;
  error: string | null;
  pick: (choice: Choice) => void;
  answer: (text: string) => void;
  /**
   * The own answer goes with an Answer button, not as it is typed: for an
   * answer that goes out at once and cannot change.
   */
  ownButton?: boolean;
};

/** The round or square mark of a choice, filled when it is in the answer. */
function Mark({ checked, multiSelect, locked }: { checked: boolean; multiSelect: boolean; locked: boolean }) {
  const filled = locked ? "border-muted-foreground bg-muted-foreground" : "border-indigo-600 bg-indigo-600 dark:border-indigo-400 dark:bg-indigo-400";
  return (
    <span
      className={`flex size-5 shrink-0 items-center justify-center border-[1.5px] ${multiSelect ? "rounded-md" : "rounded-full"} ${
        checked ? filled : "border-muted-foreground/60 bg-background"
      }`}
    >
      {checked &&
        (multiSelect ? (
          <svg viewBox="0 0 24 24" className="size-3.5 text-primary-foreground" aria-hidden="true">
            <path d="M5 12l5 5l9 -10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <span className="size-2 rounded-full bg-primary-foreground" />
        ))}
    </span>
  );
}

/** A question as a card: the question, its context, the choices and an "Other" answer. */
export function QuestionView({
  cardKey,
  threadId,
  item,
  answer,
  footer,
  note,
}: {
  cardKey: string;
  threadId: string;
  item: Question;
  answer: AnswerView;
  footer?: ReactNode;
  /** A line under the choices: what the agent said when it closed the card. */
  note?: ReactNode;
}) {
  // The own answer as typed. Without an Answer button it goes into the message
  // with every change: bb's Send does not take the focus, so a write on leaving
  // the field would come after the message went.
  const [own, setOwn] = useState<string | null>(null);
  const [writingOwn, setWritingOwn] = useState(false);
  const ownText = own ?? answer.own;
  const disabled = !answer.canAnswer || answer.locked;
  const showOwn = writingOwn || ownText !== "";
  // A skip waiting in the draft fades the choices as a sent skip does; a pick still takes it back.
  const faded = (checked: boolean) => (answer.skipped || (answer.locked && !checked) ? "opacity-50" : "");

  return (
    <section data-inbox-card={cardKey} data-inbox-question={item.question} className="not-prose my-3 space-y-3 rounded-2xl bg-muted/60 p-5 transition-shadow">
      <header className="space-y-1.5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 font-semibold [&_*]:text-lg [&_*]:leading-snug">
            <Markdown content={item.question} />
          </div>
          <span
            className={`shrink-0 pt-1 text-xs ${answer.done ? "text-green-700 dark:text-green-500" : "text-muted-foreground"}`}
          >
            {answer.status}
          </span>
        </div>
        {item.context && (
          <div className="text-sm text-muted-foreground">
            <Markdown content={item.context} />
          </div>
        )}
        {item.holdsUp && <HoldsUp work={item.holdsUp} />}
        {item.multiSelect && <p className="text-xs text-muted-foreground">Pick any</p>}
      </header>
      <ul className="space-y-3 border-t border-border pt-3">
        {item.choices.map((choice) => {
          const checked = answer.picked.has(choice.label);
          const recommended = item.recommended.includes(choice.label);
          return (
            // A click anywhere on the choice picks it, but its links, buttons and picture keep
            // their own click, and a selection in its text goes to bb's selection menu.
            <li
              key={choice.label}
              className={`flex items-start gap-3 ${disabled ? "" : "cursor-pointer"} ${faded(checked)}`}
              onClick={(event) => {
                if (disabled || (event.target as Element).closest("a, button")) return;
                if (window.getSelection()?.isCollapsed !== false) answer.pick(choice);
              }}
            >
              <button
                type="button"
                aria-pressed={checked}
                aria-label={choice.label}
                disabled={disabled}
                onClick={() => answer.pick(choice)}
                className="mt-0.5 shrink-0"
              >
                <Mark checked={checked} multiSelect={item.multiSelect} locked={answer.locked} />
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <div className="text-sm font-semibold">
                    <Markdown content={choice.label} />
                  </div>
                  {recommended && (
                    <span
                      className={`shrink-0 rounded-full border px-2 text-xs font-semibold ${
                        answer.locked
                          ? "border-muted-foreground text-muted-foreground"
                          : "border-indigo-500 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300"
                      }`}
                    >
                      Recommended
                    </span>
                  )}
                </div>
                {choice.description && (
                  <div className="text-sm text-muted-foreground">
                    <Markdown content={choice.description} />
                  </div>
                )}
                {choice.image && <ChoiceImage threadId={threadId} path={choice.image} label={choice.label} />}
              </div>
            </li>
          );
        })}
        {!(answer.locked && ownText === "") && (
          <li className={`flex gap-3 ${showOwn ? "items-start" : "items-center"} ${answer.skipped ? "opacity-50" : ""}`}>
            {ownText.trim() !== "" ? (
              <Mark checked multiSelect={item.multiSelect} locked={answer.locked} />
            ) : (
              // A drawn plus: a text "+" sits off the circle's center in most fonts.
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-muted-foreground/60 text-muted-foreground">
                <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                  <path d="M5 1.5v7M1.5 5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>
            )}
            {answer.locked ? (
              // A sent answer reads as text: a field would look as if it could still change.
              <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm">{ownText}</p>
            ) : showOwn && answer.ownButton ? (
              <div className="flex min-w-0 flex-1 items-end gap-1.5">
                <AnswerField
                  autoFocus={writingOwn && ownText === ""}
                  placeholder="Your own answer"
                  disabled={disabled}
                  value={ownText}
                  onChange={(event) => setOwn(event.target.value)}
                />
                <Button size="sm" disabled={disabled || ownText.trim() === ""} onClick={() => answer.answer(ownText.trim())}>
                  Answer
                </Button>
              </div>
            ) : showOwn ? (
              <AnswerField
                autoFocus={writingOwn && ownText === ""}
                placeholder="Your own answer"
                disabled={disabled}
                value={ownText}
                onChange={(event) => {
                  setOwn(event.target.value);
                  answer.answer(event.target.value);
                }}
                onBlur={() => {
                  setOwn(null);
                  setWritingOwn(false);
                }}
              />
            ) : (
              <button
                type="button"
                disabled={disabled}
                className="text-sm text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
                onClick={() => setWritingOwn(true)}
              >
                Other…
              </button>
            )}
          </li>
        )}
      </ul>
      {note}
      {footer && <footer>{footer}</footer>}
      {answer.error && <p className="text-xs text-destructive">{answer.error}</p>}
    </section>
  );
}
