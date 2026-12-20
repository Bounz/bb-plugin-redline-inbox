// What a part of the page asks the app overlay to draw: the overlay is another
// React tree, so the request goes through a store.
import { useSyncExternalStore } from "react";

export function overlayStore<T>() {
  let current: T | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    open: (next: T | null) => {
      current = next;
      listeners.forEach((listener) => listener());
    },
    useCurrent: (): T | null => useSyncExternalStore(subscribe, () => current),
  };
}
