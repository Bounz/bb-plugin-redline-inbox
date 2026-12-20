// The pictures open large over the page: a message's, or one of a question card.
import { overlayStore } from "@/lib/overlay-store";

export type OpenedPictures = { threadId: string; pictures: { path: string; src: string }[]; index: number };

export const { open: openPictures, useCurrent: useOpenedPictures } = overlayStore<OpenedPictures>();
