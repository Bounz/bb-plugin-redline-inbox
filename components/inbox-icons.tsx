// The plugin's own icons for bb's menus and its toolbar, in their own colors:
// a red comment, a yellow thumbs-up, a green check for answers, and the Inbox page's tray. bb gives a menu icon only a size and a
// gray text color (currentColor), so a stroke set here keeps its color.
// Artwork from Lucide (ISC license), the comment, the thumb and the copy from Tabler (MIT license).
export const COMMENT_ICON = "inbox-comment";
/** The pill of a comment: the speech bubble without the plus of the add action. */
export const COMMENT_PILL_ICON = "inbox-comment-pill";
export const COPY_ICON = "inbox-copy";
export const THUMBS_UP_ICON = "inbox-thumbs-up";
export const INBOX_ICON = "inbox-tray";
/** The pill of an answer to a question card. */
export const ANSWER_ICON = "inbox-answer";
/** The pill of a skipped question card. */
export const SKIP_ICON = "inbox-skip";

const COMMENT_COLOR = "#ef4444";
const THUMBS_UP_COLOR = "#eab308";
const ANSWER_COLOR = "#16a34a";
const SKIP_COLOR = "#737373";

function LucideIcon({ className, color, children }: { className?: string; color: string; children: React.ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Two sheets, in the text color around it. */
export function CopyIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color="currentColor">
      <path d="M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666" />
      <path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1" />
    </LucideIcon>
  );
}

export function CommentIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color={COMMENT_COLOR}>
      <path d="M8 9h8" />
      <path d="M8 13h6" />
      <path d="M12.01 18.594l-4.01 2.406v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v5.5" />
      <path d="M16 19h6" />
      <path d="M19 16v6" />
    </LucideIcon>
  );
}

export function CommentPillIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color={COMMENT_COLOR}>
      <path d="M8 9h8" />
      <path d="M8 13h6" />
      <path d="M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12" />
    </LucideIcon>
  );
}

export function ThumbsUpIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color={THUMBS_UP_COLOR}>
      <path d="M7 11v8a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1v-7a1 1 0 0 1 1 -1h3a4 4 0 0 0 4 -4v-1a2 2 0 0 1 4 0v5h3a2 2 0 0 1 2 2l-1 5a2 3 0 0 1 -2 2h-7a3 3 0 0 1 -3 -3" />
    </LucideIcon>
  );
}

/** A green check: an answer to a question card. */
export function AnswerIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color={ANSWER_COLOR}>
      <path d="M20 6 9 17l-5-5" />
    </LucideIcon>
  );
}

/** Tabler's arrow-forward-up: the question is passed over. */
export function SkipIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color={SKIP_COLOR}>
      <path d="M15 14l4 -4l-4 -4" />
      <path d="M19 10h-11a4 4 0 1 0 0 8h1" />
    </LucideIcon>
  );
}

/** The Inbox page in bb's navigation: an inbox tray, in the menu's own color. */
export function InboxTrayIcon({ className }: { className?: string }) {
  return (
    <LucideIcon className={className} color="currentColor">
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </LucideIcon>
  );
}
