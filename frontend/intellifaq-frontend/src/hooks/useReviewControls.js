import { useLayoutEffect, useRef, useState } from "react";

// One in-flight FAQ/inbox operation per mounted project. A ref guards even
// repeated events before React commits the disabled controls.
export function useReviewOperation() {
  const lock = useRef(null);
  const [current, setCurrent] = useState(null);
  function begin(key) {
    if (lock.current !== null) return false;
    lock.current = key;
    setCurrent(key);
    return true;
  }
  function end(key) {
    if (lock.current === key) {
      lock.current = null;
      setCurrent(null);
    }
  }
  return { current, begin, end };
}

// Focus only when the action's original area still owns focus (or the
// browser lost focus because that control was removed/disabled).
export function useReviewFocus() {
  const scope = useRef(null);
  const next = useRef(null);
  function move(selector, origin = scope.current, fallback) {
    const active = document.activeElement;
    if (origin?.contains(active) || active === document.body) {
      next.current = { selector, fallback, active };
    }
  }
  useLayoutEffect(() => {
    const request = next.current;
    if (!request) return;
    next.current = null;
    const active = document.activeElement;
    if (active !== request.active && active !== document.body) return;
    const target = scope.current?.querySelector(request.selector) ||
      (request.fallback && scope.current?.querySelector(request.fallback));
    if (target?.getClientRects().length && !target.disabled) target.focus();
  });
  return { scope, move };
}
