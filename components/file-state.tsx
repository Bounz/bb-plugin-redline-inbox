// Loading, error and "no thread" notes shared by the file viewers.
export function FileState({ error }: { error: string | null }) {
  return error ? (
    <p className="p-4 text-sm text-destructive">{error}</p>
  ) : (
    <p className="p-4 text-sm text-muted-foreground">Loading…</p>
  );
}

export function NoThreadNote() {
  return (
    <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
      Open this file from a thread to comment on it.
    </p>
  );
}
