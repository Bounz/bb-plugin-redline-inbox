// What the file viewers open over annotatable text: on a new selection or drawn area,
// the toolbar first and the comment box after "Comment"; on an existing
// annotation, the comment box at once.
import { AnnotatePopover } from "@/components/annotate-popover";
import { SelectionToolbar } from "@/components/selection-toolbar";
import { LIKE_TEXT } from "@/lib/annotations";
import type { AnnotationActions, FilePending } from "@/lib/files";

type Props = {
  pending: FilePending;
  actions: AnnotationActions;
  /** "Comment" on the toolbar: the viewer marks its pending target as being written. */
  onWrite: () => void;
  onClose: () => void;
};

export function FilePopover(props: Props) {
  // A new selection starts again from the toolbar.
  const { anchor, annotation } = props.pending;
  return <PendingPopover key={annotation?.id ?? `${anchor.left},${anchor.top}`} {...props} />;
}

function PendingPopover({ pending, actions, onWrite, onClose }: Props) {
  const { annotation, target } = pending;
  if (!pending.writing && target) {
    return (
      <SelectionToolbar
        anchor={pending.anchor}
        // A drawn area has no text of its own to copy.
        copyText={target.region ? undefined : target.quote}
        onComment={onWrite}
        onLike={() => {
          void actions.add(target, LIKE_TEXT);
          onClose();
        }}
        onClose={onClose}
      />
    );
  }
  return (
    <AnnotatePopover
      key={annotation?.id ?? "new"}
      anchor={pending.anchor}
      quote={(annotation ?? target)?.region ? undefined : (annotation ?? target)?.quote}
      initial={annotation}
      onCancel={onClose}
      onDelete={annotation && (() => void actions.remove(annotation.id).then(onClose))}
      onSubmit={(text) => {
        void (annotation ? actions.update(annotation.id, text) : actions.add(target, text));
        onClose();
      }}
    />
  );
}
