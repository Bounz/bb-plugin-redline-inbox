// The questions agents ask through the Agent Backlog plugin
// (backlog_ask). That plugin keeps them on its board, not in the thread, so
// the Inbox reads them from its RPC and answers through it: the same call as
// the board's own answer buttons, so the card on the board closes as usual.
//
// Only the fields read here are described, and checked: if Agent Backlog
// changes them, the read fails with an error instead of showing nothing.
import { experimental_useRpcQuery, type StandardSchemaV1 } from "@get-bb/plugin-sdk/app";

export const BACKLOG_PLUGIN = "agent-backlog";

/** An open question of a backlog task, asked by the agent of one thread. */
export type BacklogQuestion = {
  taskId: number;
  taskTitle: string;
  threadId: string;
  question: string;
  /** What the agent already did, as it wrote it. */
  done: string | null;
  options: string[];
  /** Epoch ms when the default answer applies, or null. */
  deadline: number | null;
  default: string | null;
};

type Run = {
  threadId: string | null;
  state: string;
  question: string | null;
  questionDone: string | null;
  interaction: boolean;
  options: string[];
  askDeadline: number | null;
  askDefault: string | null;
};
type Board = { tasks: { id: number; title: string; run: Run | null }[] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const nullable = (value: unknown, type: string) => value === null || typeof value === type;

function runProblem(run: unknown): string | null {
  if (run === null) return null;
  if (!isRecord(run)) return "run is not an object";
  if (!nullable(run.threadId, "string") || typeof run.state !== "string") return "run has no threadId or state";
  if (!nullable(run.question, "string") || !nullable(run.questionDone, "string")) return "run has no question";
  if (typeof run.interaction !== "boolean") return "run has no interaction flag";
  if (!Array.isArray(run.options) || !run.options.every((option) => typeof option === "string")) return "run has no options";
  if (!nullable(run.askDeadline, "number") || !nullable(run.askDefault, "string")) return "run has no deadline or default";
  return null;
}

/** A Standard Schema that checks a value with `problem` and passes it on unchanged. */
function checked<T>(problem: (value: unknown) => string | null): StandardSchemaV1<T, T> {
  return {
    "~standard": {
      version: 1,
      vendor: "inbox",
      validate: (value) => {
        const message = problem(value);
        return message === null ? { value: value as T } : { issues: [{ message: `Agent Backlog answered in an unknown shape: ${message}` }] };
      },
    },
  };
}

const boardOutput = checked<Board>((value) => {
  if (!isRecord(value) || !Array.isArray(value.tasks)) return "no tasks";
  for (const task of value.tasks) {
    if (!isRecord(task) || typeof task.id !== "number" || typeof task.title !== "string") return "a task has no id or title";
    const problem = runProblem(task.run);
    if (problem !== null) return problem;
  }
  return null;
});

/** The two methods of Agent Backlog's RPC the Inbox calls. */
export const backlogContract = {
  board: {
    input: checked<{ scope: "all" | "mine" }>(() => null),
    output: boardOutput,
    // Agent Backlog marks "board" stale whenever a task changes.
    tags: () => ["board"],
  },
  answer: {
    input: checked<{ id: number; text: string }>(() => null),
    output: checked<{ ok: true }>((value) => (isRecord(value) && value.ok === true ? null : "no ok")),
  },
} as const;

/** Every open question on the board: a run that waits on the user's typed answer. */
export function useBacklogQuestions() {
  const board = experimental_useRpcQuery({
    contract: backlogContract,
    pluginId: BACKLOG_PLUGIN,
    method: "board",
    input: { scope: "all" },
  });
  const questions: BacklogQuestion[] = (board.data?.tasks ?? []).flatMap(({ id, title, run }) =>
    run && run.state === "needs_you" && !run.interaction && run.question && run.threadId
      ? [
          {
            taskId: id,
            taskTitle: title,
            threadId: run.threadId,
            question: run.question,
            done: run.questionDone,
            options: run.options,
            deadline: run.askDeadline,
            default: run.askDefault,
          },
        ]
      : [],
  );
  return { questions, error: board.error };
}
