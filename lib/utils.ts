import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatHomePathForDisplay(pathValue: string): string {
  const homePrefix =
    pathValue.match(/^\/Users\/[^/]+(?=\/|$)/)?.[0] ??
    pathValue.match(/^\/home\/[^/]+(?=\/|$)/)?.[0] ??
    pathValue.match(/^\/root(?=\/|$)/)?.[0] ??
    pathValue.match(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+(?=[\\/]|$)/i)?.[0];
  return homePrefix === undefined
    ? pathValue
    : `~${pathValue.slice(homePrefix.length)}`;
}

/**
 * A line of this plugin above a thread's composer. It fills the free width of
 * the line, so a click anywhere on the line hits it. As bb's own buttons on that
 * line, it has padding and a hover background, and grows taller under a finger.
 */
export const SEGMENT_BUTTON =
  "inline-flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground pointer-coarse:min-h-8";
