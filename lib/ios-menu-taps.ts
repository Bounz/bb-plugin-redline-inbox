// bb's selection menu runs a button on a finger's pointerup and drops the
// click that follows. While text is selected, an iPhone often sends no
// pointerup at all, only the click, so nothing runs. Until bb fixes its menu,
// the plugin runs its own buttons on such a click. bb draws each button with
// the icon the plugin gave it; if bb changes its markup, nothing matches and
// the buttons behave as bb makes them.

const MENU = '[aria-label="Selection actions"]';

/** The run of each of the plugin's menu buttons for the current selection, by its icon. */
const runs = new Map<string, () => unknown>();

/** Keep the run bb got for a button; returns the same item for bb. */
export function remember<T extends { run: () => unknown }>(icon: string, item: T): T {
  runs.set(icon, item.run);
  return item;
}

/** Run the plugin's menu buttons on a click bb drops; returns the undo. */
export function runDroppedMenuTaps() {
  let touched: Element | null = null;
  const button = (event: Event) => (event.target as Element | null)?.closest?.(`${MENU} button`) ?? null;
  const onDown = (event: PointerEvent) => {
    touched = event.pointerType === "touch" ? button(event) : null;
  };
  const onUp = () => {
    touched = null;
  };
  const onClick = (event: MouseEvent) => {
    const target = button(event);
    if (target === null || target !== touched) return;
    touched = null;
    const icon = target.querySelector("[data-icon]")?.getAttribute("data-icon");
    const run = icon ? runs.get(icon) : undefined;
    if (!run) return;
    // As bb's own button does: the run reads the selection, then the selection goes and the menu with it.
    void run();
    window.getSelection()?.removeAllRanges();
  };
  const capture = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", onDown, capture);
  window.addEventListener("pointerup", onUp, capture);
  window.addEventListener("pointercancel", onUp, capture);
  window.addEventListener("click", onClick, capture);
  return () => {
    window.removeEventListener("pointerdown", onDown, capture);
    window.removeEventListener("pointerup", onUp, capture);
    window.removeEventListener("pointercancel", onUp, capture);
    window.removeEventListener("click", onClick, capture);
  };
}
