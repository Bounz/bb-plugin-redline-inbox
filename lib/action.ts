// An action item: something only the user can do outside the chat before the
// agent can go on (merge a pull request, approve a deploy, sign in), as
// Plannotator Inbox's `:::action`. The agent writes it as a fenced block; the
// app draws it as a card with Done, Can't do it and Skip. No React and no
// browser APIs: the server tells the agent the format.

/** The fence language the app draws as an action card. */
export const ACTION_LANGUAGE = "action";

export type Action = {
  /** What to do, as an order: the block's first line. */
  order: string;
  /** Why, and the commands to run, as Markdown. */
  why: string;
  /** Where to do it; a URL becomes an Open button. */
  where?: string;
  /** What waits for it, from a `Holds up:` line. */
  holdsUp?: string;
  /** Earlier action items or questions it asks again, from its `Replaces:` lines. */
  replaces: string[];
};

/**
 * Read an action block. The first line is the order, the rest the why;
 * `Where:`, `Holds up:` and `Replaces:` lines outside code blocks are read
 * apart.
 */
export function parseAction(code: string): Action | { error: string } {
  const body: string[] = [];
  const replaces: string[] = [];
  let where: string | undefined;
  let holdsUp: string | undefined;
  let fenced = false;
  for (const line of code.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const meta = fenced ? null : /^(Where|Holds up|Replaces):\s*(.+)$/.exec(line.trim());
    if (meta?.[1] === "Where") where = meta[2].trim();
    else if (meta?.[1] === "Holds up") holdsUp = meta[2].trim();
    else if (meta?.[1] === "Replaces") replaces.push(meta[2].trim());
    else body.push(line);
  }
  const [order = "", ...why] = body.join("\n").trim().split("\n");
  if (order.trim() === "") return { error: "The action item has no text" };
  return {
    order: order.trim(),
    why: why.join("\n").trim(),
    ...(where ? { where } : {}),
    ...(holdsUp ? { holdsUp } : {}),
    replaces,
  };
}

/** What the agent is told about action items, in every thread. */
export const ACTION_INSTRUCTIONS = `## Action items only the user can do

When you cannot go on until the user does something outside this conversation that you cannot do yourself (merge a pull request you may not merge, approve a deploy, sign in, touch a security key), write one fenced block per blocker and go on with what you can:

\`\`\`${ACTION_LANGUAGE}
Approve the production deploy on Vercel
The 4.2 build passed every check and waits under "Promote to Production".

Where: https://vercel.com/acme/web/deployments
Holds up: release 4.2
\`\`\`

- The first line is what to do, as an order. Then why, in a line or two. Each command the user must run goes in its own code block fenced with \`~~~\` (three backticks would end the action block), in the order to run them.
- Optional lines: \`Where: <url or place>\` (a URL becomes an Open button), \`Holds up: <work>\`, and \`Replaces: <earlier item>\` when you ask for it again.
- The user marks it Done, Can't do it (with a reason) or Skip; that comes with their next message. Skip means they chose not to do it: carry on without it where you can and do not ask for it again unless they bring it up.
- Never use it for a decision (ask a question block), for something you can do yourself, or as a checklist or a status update.`;
