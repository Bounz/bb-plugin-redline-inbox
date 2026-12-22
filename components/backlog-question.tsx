// An open question of a task (Agent Backlog's backlog_ask): the same card as a
// question block in a reply, with the deadline under it. The thread's open
// questions list above the composer opens it. A tap answers through Agent
// Backlog at once, as from the board, and the agent goes on.
import { useState } from "react";
import { experimental_useRpcMutation } from "@get-bb/plugin-sdk/app";
import { QuestionView } from "@/components/question-card";
import { ActionView } from "@/components/action-card";
import { readChoice, type Question } from "@/lib/question";
import { BACKLOG_PLUGIN, backlogContract, useBacklogQuestions, type BacklogQuestion } from "@/lib/backlog";

/** The task question waiting for the user in this thread, or null. */
export function useThreadQuestion(threadId: string): BacklogQuestion | null {
  return useBacklogQuestions().questions.find((question) => question.threadId === threadId) ?? null;
}

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

const CANT = /^Can't do it: /;

// An agent marks its pick inside the option's text: "10 s — … (recommended)".
const RECOMMENDED = /\s*\((?:recommended|рекомендую)\)/i;

/** Question from the backlog in the shape of a question block, for the same card. */
function asQuestion(asked: BacklogQuestion): Question {
  const [question = "", ...context] = asked.question.trim().split(/\n\s*\n/);
  const choices = asked.options.map((option) => readChoice(option.replace(RECOMMENDED, "")));
  const recommended = asked.options.findIndex((option) => RECOMMENDED.test(option));
  return {
    question,
    context: [...context, ...(asked.done ? [`**Already done:** ${asked.done}`] : [])].join("\n\n"),
    choices,
    multiSelect: false,
    recommended: recommended >= 0 ? [choices[recommended].label] : [],
    replaces: [],
  };
}

export function BacklogQuestionCard({ threadId, question }: { threadId: string; question: BacklogQuestion }) {
  const answer = experimental_useRpcMutation({ contract: backlogContract, pluginId: BACKLOG_PLUGIN, method: "answer" });
  // The answer as tapped: it shows at once, and the card goes once the board takes it.
  const [given, setGiven] = useState<string | null>(null);
  const item = asQuestion(question);
  const send = (text: string) => {
    setGiven(text);
    answer.mutate({ id: question.taskId, text }).catch(() => setGiven(null));
  };
  const status = given === null ? "Task asks" : answer.isPending ? "Sending…" : "Answered";
  const footer = question.deadline !== null && question.default && (
    <p className="text-xs text-muted-foreground">
      No answer by {when(question.deadline)}: the agent takes «{question.default}».
    </p>
  );

  // One option is no choice: it is what to say once a task is done, so the card is an action item.
  if (question.options.length === 1) {
    const reason = given !== null && given !== question.options[0] ? given.replace(CANT, "") : "";
    return (
      <div className="px-1 pb-1">
        <ActionView
          cardKey={`backlog#${question.taskId}`}
          action={{ order: item.question, why: [item.context, `Done sends «${question.options[0]}».`].filter(Boolean).join("\n\n"), replaces: [] }}
          answer={{
            done: given === question.options[0],
            reason,
            locked: given !== null,
            skipped: false,
            canAnswer: !answer.isPending,
            status: given === null ? "Task asks" : answer.isPending ? "Sending…" : reason ? "Can't do it" : "Done",
            answered: given === question.options[0] && !answer.isPending,
            error: answer.error?.message ?? null,
            markDone: () => send(question.options[0]),
            cantDo: (text) => send(`Can't do it: ${text}`),
            reasonButton: true,
          }}
        />
        {footer && <div className="px-5 pb-2">{footer}</div>}
      </div>
    );
  }

  const picked = item.choices.find((choice, index) => question.options[index] === given || choice.label === given);
  return (
    <div className="px-1 pb-1">
      <QuestionView
        cardKey={`backlog#${question.taskId}`}
        threadId={threadId}
        item={item}
        answer={{
          picked: new Set(picked ? [picked.label] : []),
          own: picked || given === null ? "" : given,
          locked: given !== null,
          skipped: false,
          canAnswer: !answer.isPending,
          status,
          done: given !== null && !answer.isPending,
          error: answer.error?.message ?? null,
          pick: (choice) => send(question.options[item.choices.indexOf(choice)]),
          answer: send,
          ownButton: true,
        }}
        footer={footer}
      />
    </div>
  );
}
