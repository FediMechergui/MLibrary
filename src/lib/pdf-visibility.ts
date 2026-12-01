type Group = {
  observer: IntersectionObserver;
  callbacks: Map<Element, (visible: boolean) => void>;
};
const roots = new WeakMap<Element, Group>();
/** A long PDF shares one observer instead of creating an observer per page. */
export function observePdfPage(
  element: Element,
  root: Element,
  change: (visible: boolean) => void,
) {
  let group = roots.get(root);
  if (!group) {
    const callbacks = new Map<Element, (visible: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) callbacks.get(e.target)?.(e.isIntersecting);
      },
      { root, rootMargin: "100% 0px" },
    );
    group = { observer, callbacks };
    roots.set(root, group);
  }
  group.callbacks.set(element, change);
  group.observer.observe(element);
  return () => {
    group!.observer.unobserve(element);
    group!.callbacks.delete(element);
    if (!group!.callbacks.size) {
      group!.observer.disconnect();
      roots.delete(root);
    }
  };
}
