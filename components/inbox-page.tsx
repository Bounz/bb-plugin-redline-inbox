// The Inbox page, as in Plannotator Inbox: every thread in two lists, the ones
// waiting for you and the quiet ones (what the agent said last, whether it
// asks you something) in bb's left column, and the chosen thread beside it. Read state and archive are bb's own; the page
// keeps nothing of its own.
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  experimental_usePluginId,
  experimental_useSidebarThreads,
  ThreadChat,
  useBbContext,
  useBbNavigate,
  useSdk,
  type PluginNavPanelProps,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { useIsCompactViewport } from "@/components/ui/hooks/use-compact-viewport";
import { Icon } from "@/components/ui/icon";
import { useBacklogQuestions } from "@/lib/backlog";
import { useAnnotationsChange } from "@/lib/annotations";
import { openQuestions, readAnnotations, readQuestions, readRevision, type Annotation, type AskedQuestion } from "@/lib/feedback";

/** The page's path under /plugins/<pluginId>/; a thread id after it opens that thread. */
export const INBOX_PATH = "inbox";

/**
 * Each thread's last agent reply, kept while the page of bb is open. Read for
 * the rows on screen only, and again when the thread's status changes: a turn
 * that ends leaves a new reply.
 */
const replies = new Map<string, { at: number; text: string | null }>();

function useReply(thread: PluginSidebarThread, onScreen: boolean) {
  const sdk = useSdk();
  const [, rerender] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { id: threadId, experimental_statusChangedAt: at } = thread;
  const due = onScreen && !isRunning(thread) && replies.get(threadId)?.at !== at;
  useEffect(() => {
    if (!due) return;
    sdk.threads.output({ threadId }).then(
      ({ output }) => {
        replies.set(threadId, { at, text: output });
        setError(null);
        rerender((value) => value + 1);
      },
      (cause) => setError(String(cause)),
    );
  }, [sdk, due, threadId, at]);
  return { text: replies.get(threadId)?.text ?? null, error };
}

/** Threads the page lists: bb's active, visible threads. */
function useInboxThreads() {
  const state = experimental_useSidebarThreads();
  return { ...state, threads: state.threads.filter((thread) => !thread.isHidden && !thread.isArchived) };
}

const isRunning = (thread: PluginSidebarThread) => thread.status !== "idle" && thread.status !== "error";

/** bb reads the metadata of at most this many threads in one call. */
const METADATA_BATCH = 200;

/** What the plugin keeps on each thread about questions: the ones asked, and the annotations that answer them. */
function useQuestionState(threadIds: readonly string[]) {
  const sdk = useSdk();
  const pluginId = experimental_usePluginId();
  const [state, setState] = useState<Record<string, { revision: number; asked: AskedQuestion[]; annotations: Annotation[] }>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    async (ids: string[]) => {
      try {
        for (let start = 0; start < ids.length; start += METADATA_BATCH) {
          const { threads } = await sdk.threads.experimental_listPluginMetadata({ pluginId, threadIds: ids.slice(start, start + METADATA_BATCH) });
          const read = threads.map(({ threadId, metadata }) => [threadId, { revision: readRevision(metadata), asked: readQuestions(metadata), annotations: readAnnotations(metadata) }] as const);
          // A read that comes back after a newer one is dropped.
          setState((now) => ({ ...now, ...Object.fromEntries(read.filter(([threadId, data]) => data.revision > (now[threadId]?.revision ?? -1))) }));
        }
        setError(null);
      } catch (cause) {
        setError(String(cause));
      }
    },
    [sdk, pluginId],
  );
  const ids = threadIds.join(",");
  useEffect(() => void load(ids === "" ? [] : ids.split(",")), [load, ids]);
  useAnnotationsChange(({ threadId }) => threadIds.includes(threadId) && void load([threadId]));
  return { stateOf: (threadId: string) => state[threadId] ?? { asked: [], annotations: [] }, error };
}

/**
 * The questions each thread asks the user that they have not answered or
 * skipped. `asking` counts those of the last turn while the agent is not at
 * work, plus a question waiting on the Agent Backlog board: they keep
 * the thread waiting. `unanswered` counts every open question of the thread,
 * older turns' too, for the row's question mark.
 */
function useAsking(threads: readonly PluginSidebarThread[]) {
  const { stateOf, error } = useQuestionState(threads.map((thread) => thread.id));
  const onBoard = new Set(useBacklogQuestions().questions.map((question) => question.threadId));
  const open = (thread: PluginSidebarThread) => {
    const { asked, annotations } = stateOf(thread.id);
    return openQuestions(asked, annotations);
  };
  const extra = (thread: PluginSidebarThread) => (onBoard.has(thread.id) ? 1 : 0);
  // The server sees a turn end after bb changes the thread's status.
  const ofLastTurn = (thread: PluginSidebarThread, { at, turnEndedAt }: AskedQuestion) =>
    !isRunning(thread) && (turnEndedAt ?? at) >= thread.experimental_statusChangedAt;
  const asking = (thread: PluginSidebarThread) => open(thread).filter((question) => ofLastTurn(thread, question)).length + extra(thread);
  const unanswered = (thread: PluginSidebarThread) => open(thread).length + extra(thread);
  return { asking, unanswered, error };
}

/** How many threads ask the user something: the nav badge. */
export function useAskingCount() {
  const { threads } = useInboxThreads();
  const { asking } = useAsking(threads);
  return threads.filter((thread) => asking(thread) > 0).length;
}

/** The reply as one plain paragraph for the list: question blocks are counted, not shown. */
function snippet(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/** Unanswered questions: a question mark in a circle and their number. */
export function AskTag({ count }: { count: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400"
      aria-label={count === 1 ? "1 question waits for your answer" : `${count} questions wait for your answer`}
    >
      <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M9.4 9.2a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.4-2.6 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="17.3" r="1.2" fill="currentColor" />
      </svg>
      {count}
    </span>
  );
}

function ThreadRow({
  thread,
  project,
  asks,
  selected,
  quiet,
  onOpen,
  onMarkRead,
  onArchive,
}: {
  thread: PluginSidebarThread;
  project: string | null;
  asks: number;
  selected: boolean;
  /** In the Quiet list: drawn paler, so what waits for the user stands out. */
  quiet: boolean;
  onOpen: () => void;
  /** Null when there is nothing to mark: the thread is read already. */
  onMarkRead: (() => void) | null;
  onArchive: () => void;
}) {
  const running = isRunning(thread);
  const row = useRef<HTMLLIElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, []);
  const { text: reply, error } = useReply(thread, onScreen);
  const text = running || reply === null ? "" : snippet(reply);
  return (
    <li
      ref={row}
      className={`group/inbox-row relative cursor-pointer border-b border-border px-3 py-2.5 ${selected ? "bg-muted" : "hover:bg-muted/50"}`}
      onClick={onOpen}
    >
      {/* A fixed height: the buttons that replace the time on hover are taller than the text. */}
      <div className="flex h-5 items-center gap-2">
        {thread.isUnread && <span className="size-2 shrink-0 rounded-full bg-red-500" aria-label="Unread" />}
        <span className={`min-w-0 flex-1 truncate text-sm ${thread.isUnread ? "font-semibold" : quiet ? "font-normal text-muted-foreground" : "font-medium"}`}>{thread.displayTitle}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground group-hover/inbox-row:hidden">{ago(thread.latestAttentionAt)}</span>
        {onMarkRead && (
          <Button
            variant="ghost"
            size="icon"
            className="relative hidden size-5 shrink-0 text-muted-foreground group-hover/inbox-row:inline-flex"
            aria-label={`Mark ${thread.displayTitle} as read`}
            onClick={(event) => {
              event.stopPropagation();
              onMarkRead();
            }}
          >
            <Icon name="Check" className="size-3.5" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="relative hidden size-5 shrink-0 text-muted-foreground group-hover/inbox-row:inline-flex"
          aria-label={`Archive ${thread.displayTitle}`}
          onClick={(event) => {
            event.stopPropagation();
            onArchive();
          }}
        >
          <Icon name="Archive" className="size-3.5" />
        </Button>
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        {asks > 0 && <AskTag count={asks} />}
        {project && <span className="truncate text-[11px] text-muted-foreground">{project}</span>}
      </div>
      {running && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" aria-hidden />
          Working
        </p>
      )}
      {text && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{text}</p>}
      {error && <p className="mt-1 line-clamp-2 text-xs text-destructive">Cannot read the last reply: {error}</p>}
    </li>
  );
}

/**
 * A thread waits for the user while the agent is not at work and it asks
 * something, has a reply they have not read, or is open here and waited when
 * the user opened it or got its reply while open: bb marks it read on sight,
 * and the row stays put while the user reads it.
 */
const waits = (thread: PluginSidebarThread, asks: number, held: boolean) =>
  !isRunning(thread) && (asks > 0 || thread.isUnread || held);
const recentFirst = (a: PluginSidebarThread, b: PluginSidebarThread) => b.latestAttentionAt - a.latestAttentionAt;

/** The thread a sub-path of this page shows, or null at the list. */
const threadOf = (subPath: string) => subPath.replace(/^\/+|\/+$/g, "") || null;

/**
 * The thread this plugin's Inbox page shows when the caller renders on it, or
 * null elsewhere. bb opens a file linked from the page's chat with no thread
 * of its own, so the file viewer takes the page's thread.
 */
export function useInboxPageThread(): string | null {
  const page = useBbContext().experimental_pluginPanel;
  const pluginId = experimental_usePluginId();
  return page && page.pluginId === pluginId && page.path === INBOX_PATH ? threadOf(page.subPath) : null;
}

/** Every thread in two lists: the ones waiting for the user, and the quiet ones. */
function InboxList({
  selected,
  onOpen,
  onArchived,
}: {
  selected: string | null;
  onOpen: (threadId: string) => void;
  /** Called once a thread is archived. */
  onArchived: (threadId: string) => void;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { threads, projects, status } = useInboxThreads();
  const { asking, unanswered, error } = useAsking(threads);
  const projectName = new Map(projects.map((project) => [project.id, project.isPersonal ? null : project.name]));

  // The open thread that waits: it stays in "Waiting for you" while open.
  const [held, setHeld] = useState<string | null>(null);
  const isWaiting = (thread: PluginSidebarThread) => waits(thread, asking(thread), thread.id === held && thread.id === selected);
  const waiting = threads.filter(isWaiting).sort(recentFirst);
  // Threads with open questions lead: older turns still ask the user something.
  const asks = (thread: PluginSidebarThread) => (unanswered(thread) > 0 ? 1 : 0);
  const quiet = threads.filter((thread) => !isWaiting(thread)).sort((a, b) => asks(b) - asks(a) || recentFirst(a, b));
  const openRow = (thread: PluginSidebarThread) => {
    setHeld(isWaiting(thread) ? thread.id : null);
    onOpen(thread.id);
  };
  // The agent finishes in the open thread: bb marks the reply read at once,
  // so hold the thread, as if it was opened after the reply came.
  const selectedThread = threads.find((thread) => thread.id === selected);
  const selectedRunning = selectedThread !== undefined && isRunning(selectedThread);
  const wasRunning = useRef<{ id: string | null; running: boolean }>({ id: null, running: false });
  useEffect(() => {
    const before = wasRunning.current;
    wasRunning.current = { id: selected, running: selectedRunning };
    if (before.id !== selected && held !== selected) setHeld(null);
    if (selected !== null && before.id === selected && before.running && !selectedRunning) setHeld(selected);
  }, [selected, selectedRunning, held]);

  return (
    <>
        {status === "loading" && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
        {status === "error" && <p className="p-3 text-sm text-destructive">Cannot read the threads</p>}
        {error && <p className="p-3 text-sm text-destructive">Cannot read which questions wait: {error}</p>}
          {[
            { title: "Waiting for you", list: waiting },
            { title: "Quiet", list: quiet },
          ].map(({ title, list }) => (
            <section
              key={title}
              aria-label={title}
              // The gap parts Quiet from waiting threads; under "Nothing waits for you" it would read as a missing row.
              className={title === "Quiet" ? (waiting.length > 0 ? "mt-8 border-t border-border bg-muted/45" : "bg-muted/45") : undefined}
            >
              {/* Sticky, so opaque: Quiet's header has its rows' gray laid on the surface's color. */}
              <h2
                className={`sticky top-0 z-10 flex items-center gap-1.5 border-b border-border px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground ${
                  title === "Quiet" ? "pt-1.5 bg-[color-mix(in_oklab,var(--muted)_45%,var(--inbox-surface))]" : "pt-0 bg-(--inbox-surface)"
                }`}
              >
                {title}
                <span className="font-normal">{list.length}</span>
                {/* The page hides bb's thread list, and with it bb's New thread button. */}
                {title === "Waiting for you" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-6 px-1.5 text-xs font-normal normal-case tracking-normal"
                    onClick={() => navigate.toCompose({ focusPrompt: true })}
                  >
                    <Icon name="MessageSquarePlus" className="size-3.5" /> New thread
                  </Button>
                )}
              </h2>
              {list.length === 0 && title === "Waiting for you" && (
                <p className="border-b border-border px-3 py-3 text-xs text-muted-foreground">Nothing waits for you.</p>
              )}
              <ul className={title === "Quiet" ? "[&>li:not(:hover)]:opacity-80" : undefined}>
                {list.map((thread) => (
                  <ThreadRow
                    key={thread.id}
                    thread={thread}
                    project={projectName.get(thread.projectId) ?? null}
                    asks={unanswered(thread)}
                    selected={thread.id === selected}
                    quiet={title === "Quiet"}
                    onOpen={() => openRow(thread)}
                    onMarkRead={thread.isUnread ? () => void sdk.threads.markRead({ threadId: thread.id }).catch((cause) => toast.error(String(cause))) : null}
                    onArchive={() =>
                      sdk.threads.archive({ threadId: thread.id }).then(
                        () => onArchived(thread.id),
                        (cause) => toast.error(String(cause)),
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
    </>
  );
}

/** The page's thread and the way to another one, for the list and the chat. */
function usePageThread(subPath: string) {
  const navigate = useBbNavigate();
  const selected = threadOf(subPath);
  const open = (threadId: string | null) =>
    navigate.toPluginPanel(INBOX_PATH, threadId === null ? { replace: true } : { subPath: threadId });
  return { selected, open };
}

function PageList({ subPath }: PluginNavPanelProps) {
  const { selected, open } = usePageThread(subPath);
  return <InboxList selected={selected} onOpen={open} onArchived={(threadId) => threadId === selected && open(null)} />;
}

/** The list in bb's left column, in place of bb's thread list while the page is open. The margins undo the column's own padding: the rows go edge to edge. */
export function InboxSidebar({ subPath }: PluginNavPanelProps) {
  return (
    <div className="-mx-2 [--inbox-surface:var(--sidebar)]">
      <PageList subPath={subPath} />
    </div>
  );
}

/** The chosen thread. On a phone, where bb's left column is a closed drawer, the page is the list until a thread is chosen. */
export function InboxPage({ subPath }: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const { threads } = useInboxThreads();
  const { selected, open } = usePageThread(subPath);
  const isCompact = useIsCompactViewport();

  if (selected === null) {
    return isCompact ? (
      <div className="h-full overflow-y-auto [--inbox-surface:var(--background)]">
        <PageList subPath={subPath} />
      </div>
    ) : (
      <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Pick a thread</p>
    );
  }
  return (
    <div
      className="flex h-full min-h-0 flex-col"
      // On a page with its own left column bb takes Escape as Back to app, even
      // from a text field. Here the first Escape only leaves the field.
      onKeyDownCapture={(event) => {
        const field = event.target as HTMLElement;
        if (event.key !== "Escape" || event.nativeEvent.isComposing || !field.matches("input, textarea, [contenteditable=true]")) return;
        event.preventDefault();
        field.blur();
      }}
    >
      <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
        {isCompact && (
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => open(null)}>
            <Icon name="ChevronLeft" className="size-4" /> Inbox
          </Button>
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{threads.find((thread) => thread.id === selected)?.displayTitle}</span>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => navigate.toThread(selected)}>
          Open in bb
        </Button>
      </div>
      <ThreadChat key={selected} threadId={selected} variant="compact" className="min-h-0 flex-1" />
    </div>
  );
}
