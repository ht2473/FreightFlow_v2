export function motionAllowed() {
  return (
    !document.documentElement.hasAttribute("data-motion-off") &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
