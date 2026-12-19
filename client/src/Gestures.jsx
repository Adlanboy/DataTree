import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown } from "lucide-react";
import { useLanguage } from "./Locale.jsx";

const controls = "button,a,input,select,textarea,summary,video,audio,[contenteditable=true],[role=dialog]";
const threshold = 84;
const atTop = () => window.scrollY <= 0 && (document.scrollingElement?.scrollTop || 0) <= 0;

// The listener is active only on pages with a refresh operation. Other pages
// retain their native scrolling behavior, including media swipes and map zoom.
export function PullRefresh({ target, enabled, section, onRefresh }) {
  const { t } = useLanguage();
  const [hint, setHint] = useState("");
  const callback = useRef(onRefresh);
  callback.current = onRefresh;
  useEffect(() => {
    const node = target.current;
    if (!enabled || !node) return;
    let origin;
    let ready = false;
    const html = document.documentElement;
    html.classList.add("dt-pull-enabled");
    function reset() {
      origin = null;
      ready = false;
      setHint("");
    }
    function start(event) {
      reset();
      if (!atTop() || event.touches.length !== 1 || event.target.closest(controls + ",.tabs,.comments,.feed-forms")) return;
      const { clientX, clientY } = event.touches[0];
      origin = { x: clientX, y: clientY };
    }
    function move(event) {
      if (!origin) return;
      if (event.touches.length !== 1 || !atTop() || !event.cancelable) return reset();
      const dy = event.touches[0].clientY - origin.y;
      const dx = Math.abs(event.touches[0].clientX - origin.x);
      if (dy < -5 || (dx > 10 && dx > dy * 0.6)) return reset();
      if (dy < 10) {
        ready = false;
        setHint("");
        return;
      }
      event.preventDefault();
      ready = dy >= threshold;
      setHint(ready ? "Solte para atualizar" : "Puxe para atualizar");
    }
    function end() {
      const refresh = origin && ready && atTop() && navigator.onLine !== false && !document.querySelector('[role="dialog"]');
      reset();
      if (refresh) callback.current();
    }
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", reset);
    return () => {
      html.classList.remove("dt-pull-enabled");
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", reset);
      reset();
    };
  }, [target, enabled, section]);
  return hint && enabled ? <div className="dt-pull-hint" role="status" data-ready={hint === "Solte para atualizar"}>
    <ArrowDown size={16} aria-hidden="true" />{t(hint)}
  </div> : null;
}

export function usePostActions(enabled = true) {
  const [open, setOpen] = useState(false);
  const start = useRef(null);
  function cancel() {
    clearTimeout(start.current?.timer);
    start.current = null;
  }
  useEffect(() => cancel, []);
  useEffect(() => {
    if (!open) return;
    function back(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
    }
    window.addEventListener("datatree-back", back, true);
    return () => window.removeEventListener("datatree-back", back, true);
  }, [open]);
  const handlers = enabled ? {
    tabIndex: 0,
    "aria-keyshortcuts": "Shift+F10",
    onPointerDown(event) {
      cancel();
      if (!event.isPrimary || event.pointerType === "mouse" || event.target.closest(controls)) return;
      const article = event.currentTarget;
      start.current = {
        x: event.clientX, y: event.clientY,
        timer: setTimeout(() => {
          cancel();
          if (document.hidden || document.querySelector('[role="dialog"]')) return;
          article.focus({ preventScroll: true });
          setOpen(true);
        }, 550),
      };
    },
    onPointerCancel: cancel,
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerMove(event) {
      const point = start.current;
      if (point && Math.hypot(point.x - event.clientX, point.y - event.clientY) > 10) cancel();
    },
    onContextMenu(event) {
      if (event.target.closest(controls) || window.getSelection()?.toString()) return;
      event.preventDefault();
      cancel();
      event.currentTarget.focus({ preventScroll: true });
      setOpen(true);
    },
    onKeyDown(event) {
      if (event.target !== event.currentTarget || !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
      event.preventDefault();
      setOpen(true);
    },
  } : {};
  return { handlers, open, close: () => setOpen(false) };
}

export function PostActions({ Modal, onClose, actions }) {
  const { t } = useLanguage();
  return createPortal(<Modal onClose={onClose} title={t("Ações da publicação")}>
    <div className="dt-context-actions">
      {actions.filter(Boolean).map(([label, action, disabled]) =>
        <button className="secondary" key={label} disabled={!!disabled} type="button" onClick={() => {
          onClose();
          action();
        }}>{t(label)}</button>
      )}
    </div>
  </Modal>, document.body);
}

// Restrict horizontal gestures to the bottom bar. The map, video player and
// editors keep their own touch handling. Follow the actual shortcut order.
export function SwipeNavigation({ disabled, ...props }) {
  const bar = useRef(null);
  useEffect(() => {
    const node = bar.current;
    if (disabled) return;
    let origin;
    const reset = () => { origin = null; };
    const buttons = () => Array.from(node.querySelectorAll("button:not(.mobile-more-toggle)"))
      .filter(button => button.getClientRects().length);
    function start(event) {
      reset();
      if (event.touches.length !== 1 || !node.querySelector(".mobile-more-toggle")?.getClientRects().length) return;
      const current = buttons().find(button => button.getAttribute("aria-current") === "page");
      if (current) origin = { current, touch: event.touches[0] };
    }
    function move(event) {
      if (!origin) return;
      if (event.touches.length !== 1 || !event.cancelable) return reset();
      const point = event.touches[0];
      const dx = Math.abs(point.clientX - origin.touch.clientX);
      const dy = Math.abs(point.clientY - origin.touch.clientY);
      if (Math.max(dx, dy) < 10) return;
      if (dx < 2 * dy) return reset();
      event.preventDefault();
      origin.horizontal = true;
    }
    function end(event) {
      const swipe = origin;
      reset();
      if (!swipe?.horizontal || event.touches.length || !event.cancelable) return;
      event.preventDefault();
      const point = event.changedTouches[0];
      if (point.identifier !== swipe.touch.identifier) return;
      const dx = point.clientX - swipe.touch.clientX;
      if (Math.abs(dx) < Math.max(50, 2 * Math.abs(point.clientY - swipe.touch.clientY))) return;
      const tabs = buttons();
      const index = tabs.indexOf(swipe.current);
      if (index >= 0 && swipe.current.getAttribute("aria-current") === "page") {
        tabs[index - Math.sign(dx)]?.click();
      }
    }
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end, { passive: false });
    node.addEventListener("touchcancel", reset);
    return () => {
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", reset);
    };
  }, [disabled]);
  return <nav {...props} ref={bar} className="swipe-navigation" />;
}
