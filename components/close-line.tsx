// A close block in an agent reply, drawn as one line: which card the agent
// closed and how, with a click to the card; or, in red, why it closed none.
// The server closes the card when the turn ends; until then the line waits.
import { useSdk, type ExperimentalCodeFenceRendererProps } from "@get-bb/plugin-sdk/app";
import { useAnnotations } from "@/lib/annotations";
import { parseClose, type Close } from "@/lib/close";
import type { Closing } from "@/lib/feedback";
import { CLOSED_STATUS } from "@/components/question-card";
import { questionCard, showCard } from "@/components/timeline-highlights";

const plain = (text: string) => text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

const FAILED: Record<Exclude<Closing["failed"], "not-open" | undefined>, string> = {
  "no-card": "no open card has these words, so nothing closed",
  "several-cards": "several open cards have these words, so nothing closed",
  "no-quote": "your messages do not have the quoted words, so the card stays open",
};

function Line({ message, index, close }: { message: ExperimentalCodeFenceRendererProps["message"]; index: number; close: Close }) {
  const sdk = useSdk();
  const { closings } = useAnnotations(sdk, message.threadId);
  const closing = closings.find((one) => message.id.endsWith(`item:${one.by}`) && one.index === index) ?? null;
  const card = <span className="font-medium">«{plain(close.card)}»</span>;
  if (closing === null)
    return <p className="not-prose my-2 text-sm text-muted-foreground">Closes {card} when the turn ends</p>;
  if (closing.failed === "not-open")
    return <p className="not-prose my-2 text-sm text-muted-foreground">{card} is already closed or answered</p>;
  if (closing.failed !== undefined)
    return (
      <p className="not-prose my-2 text-sm text-destructive">
        Cannot close {card}: {FAILED[closing.failed]}
      </p>
    );
  const open = () => void showCard(message.threadId, questionCard({ question: closing.question ?? "", item: closing.item }), closing.turn);
  return (
    <p className="not-prose my-2 text-sm text-muted-foreground">
      <span className={closing.how === "withdrawn" ? "" : "text-green-700 dark:text-green-500"}>{CLOSED_STATUS[closing.how]}:</span>{" "}
      <button type="button" className="underline decoration-dotted underline-offset-2 hover:text-foreground" onClick={open}>
        {plain(closing.question ?? close.card)}
      </button>
      {close.text && closing.how !== "answered" && <span> — {plain(close.text)}</span>}
    </p>
  );
}

export function CloseLine({ code, status, index, message, Original }: ExperimentalCodeFenceRendererProps) {
  if (status === "streaming") return <Original />;
  const close = parseClose(code);
  if ("error" in close)
    return (
      <div className="space-y-1">
        <Original />
        <p className="text-xs text-destructive">Cannot close a card with this: {close.error}</p>
      </div>
    );
  return <Line message={message} index={index} close={close} />;
}
