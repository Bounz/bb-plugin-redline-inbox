// HTML file in a sandboxed iframe. Select text to annotate it; click a
// highlight to change or delete its annotation. The page runs its own scripts
// but has no access to bb (no allow-same-origin); a small injected bridge
// reports selections and clicks, and paints the annotations.
import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginFileOpenerProps } from "@get-bb/plugin-sdk/app";
import { FilePopover } from "@/components/file-popover";
import { FileState, NoThreadNote } from "@/components/file-state";
import { TAG, withBridge, type BridgeMessage } from "@/lib/bridge";
import type { Annotation } from "@/lib/annotations";
import { afterClickAway, fileText, useFile, useFileAnnotations, type FilePending } from "@/lib/files";

export function HtmlFile(props: PluginFileOpenerProps) {
  const { file, error } = useFile(props);
  const { annotations, actions } = useFileAnnotations(props);
  const frame = useRef<HTMLIFrameElement>(null);
  // Ids of the annotations as last sent to the bridge: its click indexes refer
  // to these. The annotation itself comes from the latest list, with its latest text.
  const painted = useRef<string[]>([]);
  const latest = useRef<Annotation[]>([]);
  latest.current = annotations;
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<FilePending | null>(null);
  const srcDoc = useMemo(() => (file ? withBridge(fileText(file)) : ""), [file]);
  const paintKey = JSON.stringify(annotations.map((item) => [item.id, item.quote, item.occurrence]));
  const editable = actions !== null;

  const post = (message: Record<string, unknown>) =>
    frame.current?.contentWindow?.postMessage({ source: TAG, ...message }, "*");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !frame.current) return;
      const data = event.data as BridgeMessage | undefined;
      if (data?.source !== TAG) return;
      if (data.type === "ready") return setReady(true);
      if (!editable) return;
      if (data.type === "click-away") return setPending(afterClickAway);
      const box = frame.current.getBoundingClientRect();
      const anchor = { left: box.left + data.left, top: box.top + data.bottom + 6 };
      if (data.type === "selection") {
        const next = { anchor: { ...anchor, above: box.top + data.top }, target: { quote: data.quote, occurrence: data.occurrence } };
        setPending((now) => (now?.writing ? now : next));
      }
      if (data.type === "open") {
        const annotation = latest.current.find((item) => item.id === painted.current[data.index]);
        if (annotation) setPending({ anchor, annotation });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [editable]);

  // A new document loads a new bridge, which says "ready" again.
  useEffect(() => setReady(false), [srcDoc]);

  useEffect(() => {
    if (!ready) return;
    painted.current = annotations.map((item) => item.id);
    post({ type: "paint", quotes: annotations.map(({ quote, occurrence }) => ({ quote, occurrence })) });
    // paintKey stands for annotations: repaint only when ids or quotes change.
  }, [ready, paintKey]);

  if (error || file === null) return <FileState error={error} />;
  return (
    <div className="flex h-full flex-col">
      {actions === null && <NoThreadNote />}
      <iframe
        ref={frame}
        title={props.path}
        className="w-full flex-1 border-0 bg-white"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
      />
      {pending && actions && (
        <FilePopover
          pending={pending}
          actions={actions}
          onWrite={() => setPending((now) => now && { ...now, writing: true })}
          onClose={() => {
            setPending(null);
            post({ type: "clear-selection" });
          }}
        />
      )}
    </div>
  );
}
