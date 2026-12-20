// bb's selection menu over an agent message lists its own "Add to chat",
// which pastes the quote into the composer as plain text, next to this
// plugin's Comment. With the plugin's setting on, the built-in one is hidden
// in every menu that also holds Comment. bb has no switch for its own
// action, so this reads the menu's markup: if bb changes it, nothing matches
// and both stay.

const NATIVE_LABEL = "Add to chat";

/** In a menu that holds Comment (found by its icon), hide the built-in item. */
function hideIn(menu: Element, ourIcon: string) {
  if (!menu.querySelector(`[data-icon="${CSS.escape(ourIcon)}"]`)) return;
  for (const button of Array.from(menu.querySelectorAll("button"))) {
    if (button.textContent?.trim() !== NATIVE_LABEL) continue;
    if (button.parentElement) button.parentElement.style.display = "none";
  }
}

/** Hide bb's Add to chat while mounted; returns the undo. `ourIcon` is the Comment item's icon. */
export function hideNativeAddToChat(ourIcon: string) {
  const scan = () => document.querySelectorAll("[data-radix-popper-content-wrapper]").forEach((menu) => hideIn(menu, ourIcon));
  const observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
  scan();
  return () => observer.disconnect();
}
