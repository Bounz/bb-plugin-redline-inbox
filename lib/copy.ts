import { toast } from "sonner";
import { experimental_copyToClipboard } from "@get-bb/plugin-sdk/app";

/** Copies through bb's own writer: it works on a phone over plain http too, where the browser's clipboard does not. */
export async function copyText(text: string) {
  if (!(await experimental_copyToClipboard({ text }))) toast.error("Cannot copy the text.");
}
