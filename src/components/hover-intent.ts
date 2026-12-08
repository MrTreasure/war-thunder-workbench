/** A passing pointer or scrolling page must not open a read-only popup. */
export function scheduleHover(open: () => void, target: EventTarget, delay = 1500) {
  const cancel = () => {
    clearTimeout(timer);
    target.removeEventListener("scroll", cancel, true);
  };
  const timer = setTimeout(() => {
    cancel();
    open();
  }, delay);
  target.addEventListener("scroll", cancel, true);
  return cancel;
}
