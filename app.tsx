// Redline Inbox for bb: comment on any piece of an agent's reply or of a file, answer
// its question cards, and every comment goes to the agent as a pill in your
// next message.
import { useEffect } from "react";
import { toast } from "sonner";
import { definePluginApp, useSdk, useSettings, type ExperimentalMessageActionSelectionInput } from "@get-bb/plugin-sdk/app";
import { HtmlFile } from "@/components/html-file";
import { ImageFile } from "@/components/image-file";
import { MarkdownFile } from "@/components/markdown-file";
import { AnnotatePopover } from "@/components/annotate-popover";
import { QuestionCard } from "@/components/question-card";
import { BacklogQuestionDetails, BacklogQuestionSummary, useBacklogQuestionVisible } from "@/components/backlog-question";
import { INBOX_PATH, InboxPage, InboxSidebar, useAskingCount } from "@/components/inbox-page";
import { FileCards } from "@/components/file-cards";
import { OpenQuestionsDetails, OpenQuestionsSummary, useOpenQuestionsVisible } from "@/components/open-questions";
import { MessagePictures } from "@/components/message-pictures";
import { ActionCard } from "@/components/action-card";
import { ACTION_LANGUAGE } from "@/lib/action";
import { QUESTION_LANGUAGE, QUESTION_MULTI_LANGUAGE } from "@/lib/question";
import { AGENT_TEXT, locateSelection, TimelineHighlights } from "@/components/timeline-highlights";
import { ANSWER_ICON, AnswerIcon, COPY_ICON, CopyIcon, SKIP_ICON, SkipIcon, COMMENT_ICON, COMMENT_PILL_ICON, CommentIcon, CommentPillIcon, INBOX_ICON, InboxTrayIcon, THUMBS_UP_ICON, ThumbsUpIcon } from "@/components/inbox-icons";
import { DRAFT_CSS, paintDraft, selectionCss } from "@/lib/highlight";
import { comment, LIKE_TEXT, uncomment, update, useThreadComposer } from "@/lib/annotations";
import { copyText } from "@/lib/copy";
import { openMessageComment, useMessageComment } from "@/lib/message-comment";
import { hideNativeAddToChat } from "@/lib/native-add-to-chat";
import { HIDE_ADD_TO_CHAT, INBOX_PANEL_ID, LINK_PREVIEW } from "@/lib/settings";
import { IMAGE_EXTENSIONS, IMAGE_OPENER } from "@/lib/files";
import { remember, runDroppedMenuTaps } from "@/lib/ios-menu-taps";
import { LinkPreview } from "@/components/link-preview";

/** The plugin's buttons in the selection menu, side by side: bb puts this group before its own, with or without its Add to chat. */
const SELECTION_GROUP = "0_redline";

/** The selected range in the page; throws when the selection is gone. */
function selectedRange(): Range {
  const selection = window.getSelection();
  if (!selection?.rangeCount) throw new Error("The selection is gone; select the text again");
  return selection.getRangeAt(0);
}

/**
 * The selected text as the user sees it, and where it is. The quote is the
 * visible text, not bb's Markdown of the selection: the highlights find it in
 * the rendered message, where `**bold**` has no stars.
 */
function selectedQuote() {
  const range = selectedRange();
  const quote = range.toString().trim();
  return { range, quote, ...locateSelection(range, quote) };
}

/** "Comment" on a selection: open the comment box under it. Empty label: bb shows the icon alone. */
function commentOnSelection({ message }: ExperimentalMessageActionSelectionInput<undefined>) {
  return remember(COMMENT_ICON, {
    label: "",
    run: () => {
      const { range, ...target } = selectedQuote();
      const rect = range.getBoundingClientRect();
      openMessageComment({
        threadId: message.threadId,
        anchor: { left: rect.left, top: rect.bottom + 6 },
        target: { messageSeq: message.experimental_messageSeq, ...target },
        range,
      });
    },
  });
}

/** "Copy" on a selection: the text as the user sees it, with its line breaks. */
function copySelection() {
  return remember(COPY_ICON, {
    label: "",
    run: async () => {
      await copyText(String(window.getSelection()));
      window.getSelection()?.removeAllRanges();
    },
  });
}

/** "👍" on a selection: nothing to write, so its pill goes into the composer at once. */
function likeSelection({ message, sdk, composer }: ExperimentalMessageActionSelectionInput<undefined>) {
  return remember(THUMBS_UP_ICON, {
    label: "",
    run: async () => {
      if (composer === null) return void toast.error("Open the thread's composer to comment.");
      const { quote, rowId, occurrence } = selectedQuote();
      const like = { text: LIKE_TEXT, messageSeq: message.experimental_messageSeq, quote, rowId, occurrence };
      await comment(sdk, composer, message.threadId, like).then(
        () => window.getSelection()?.removeAllRanges(),
        (cause) => toast.error(String(cause)),
      );
    },
  });
}

/**
 * The comment box for agent messages, drawn over bb: on a new selection, or
 * on an annotation clicked in the timeline or as a pill in the composer.
 */
function MessageCommentOverlay() {
  const sdk = useSdk();
  const pending = useMessageComment();
  const composer = useThreadComposer(pending?.threadId ?? null);
  const range = pending?.range ?? null;
  useEffect(() => {
    paintDraft(range);
    return () => paintDraft(null);
  }, [range]);
  if (pending === null) return null;
  const close = () => {
    openMessageComment(null);
    window.getSelection()?.removeAllRanges();
  };
  const { threadId, annotation, target } = pending;
  return (
    <AnnotatePopover
      key={annotation ? annotation.id : `${threadId}-${target.messageSeq}-${target.quote}`}
      anchor={pending.anchor}
      quote={annotation?.quote ?? target?.quote}
      initial={annotation}
      onCancel={close}
      onDelete={annotation && (() => uncomment(sdk, composer, threadId, annotation.id).then(close))}
      onSubmit={async (text) => {
        if (annotation) await update(sdk, threadId, annotation.id, { text });
        else if (composer === null) throw new Error("Open the thread's composer to comment.");
        else await comment(sdk, composer, threadId, { text, ...target });
        close();
      }}
    />
  );
}

/** Everything the plugin draws over bb: the message comment box, the timeline highlights, file cards, pictures opened from a message, picture link previews, the hidden Add to chat, and menu taps an iPhone loses. */
function Overlay() {
  const settings = useSettings().values;
  const hideAddToChat = settings?.[HIDE_ADD_TO_CHAT] === true;
  // Settings not read yet count as off: the preview turns on once they arrive.
  const linkPreview = settings?.[LINK_PREVIEW] === true;
  useEffect(runDroppedMenuTaps, []);
  useEffect(() => (hideAddToChat ? hideNativeAddToChat(COMMENT_ICON) : undefined), [hideAddToChat]);
  return (
    <>
      <style>{selectionCss(AGENT_TEXT, "[data-inbox-text]") + DRAFT_CSS}</style>
      <MessageCommentOverlay />
      <TimelineHighlights />
      <FileCards />
      <MessagePictures />
      {linkPreview && <LinkPreview />}
    </>
  );
}

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: THUMBS_UP_ICON, component: ThumbsUpIcon });
  app.experimental_icons.register({ name: COPY_ICON, component: CopyIcon });
  app.experimental_icons.register({ name: COMMENT_ICON, component: CommentIcon });
  app.experimental_icons.register({ name: COMMENT_PILL_ICON, component: CommentPillIcon });
  app.experimental_icons.register({ name: INBOX_ICON, component: InboxTrayIcon });
  app.experimental_icons.register({ name: ANSWER_ICON, component: AnswerIcon });
  app.experimental_icons.register({ name: SKIP_ICON, component: SkipIcon });
  app.slots.fileOpener({ id: "html", title: "Annotate", extensions: ["html", "htm"], component: HtmlFile });
  app.slots.fileOpener({ id: "markdown", title: "Annotate", extensions: ["md", "markdown"], component: MarkdownFile });
  app.slots.fileOpener({
    id: IMAGE_OPENER,
    title: "Annotate",
    extensions: IMAGE_EXTENSIONS,
    component: ImageFile,
  });
  app.slots.messageAction({
    id: "copy",
    title: "Copy",
    icon: COPY_ICON,
    experimental_group: SELECTION_GROUP,
    experimental_order: 10,
    experimental_selectionItem: copySelection,
  });
  app.slots.messageAction({
    id: "comment",
    title: "Comment",
    icon: COMMENT_ICON,
    experimental_group: SELECTION_GROUP,
    experimental_order: 20,
    experimental_selectionItem: commentOnSelection,
  });
  app.slots.messageAction({
    id: "like",
    title: "Looks good",
    icon: THUMBS_UP_ICON,
    experimental_group: SELECTION_GROUP,
    experimental_order: 30,
    experimental_selectionItem: likeSelection,
  });
  app.slots.experimental_appOverlay({ id: "overlay", component: Overlay });
  app.slots.navPanel({
    id: INBOX_PANEL_ID,
    title: "Redline Inbox",
    icon: INBOX_ICON,
    path: INBOX_PATH,
    component: InboxPage,
    experimental_sidebar: InboxSidebar,
    experimental_useBadge: () => {
      const count = useAskingCount();
      return count === 0 ? null : { count, tone: "warning", label: count === 1 ? "1 thread asks you" : `${count} threads ask you` };
    },
  });
  app.slots.experimental_codeFenceRenderer({ id: "action", languages: [ACTION_LANGUAGE], component: ActionCard });
  app.slots.experimental_codeFenceRenderer({
    id: "question",
    languages: [QUESTION_LANGUAGE, QUESTION_MULTI_LANGUAGE],
    component: QuestionCard,
  });
  app.slots.experimental_threadContextItem({
    id: "backlog-question",
    title: "Question from the backlog",
    group: "0_inbox",
    order: 0,
    banner: { summary: BacklogQuestionSummary, details: BacklogQuestionDetails, useVisible: useBacklogQuestionVisible },
  });
  app.slots.experimental_threadContextItem({
    id: "open-questions",
    title: "Open questions",
    group: "0_inbox",
    order: 1,
    banner: { summary: OpenQuestionsSummary, details: OpenQuestionsDetails, useVisible: useOpenQuestionsVisible },
  });
});
