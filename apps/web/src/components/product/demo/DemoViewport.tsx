import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

type Controls = {
  expanded: boolean;
  toggle: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
};

type SavedStyle = { value: string; priority: string };
type BodyLock = { overflow: SavedStyle; paddingRight: SavedStyle | null };

function saveStyle(style: CSSStyleDeclaration, property: string): SavedStyle {
  return { value: style.getPropertyValue(property), priority: style.getPropertyPriority(property) };
}

function restoreStyle(style: CSSStyleDeclaration, property: string, saved: SavedStyle) {
  if (saved.value) style.setProperty(property, saved.value, saved.priority);
  else style.removeProperty(property);
}

export function DemoViewport({ label, children }: {
  label: string;
  children: (controls: Controls) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.className = "demo-viewport-host";
    return element;
  });
  const inlineRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const placeholderHeight = useRef<SavedStyle | null>(null);
  const measuredInlineHeight = useRef<number | null>(null);
  const inlineScroll = useRef<{ x: number; y: number } | null>(null);
  const bodyLock = useRef<BodyLock | null>(null);
  const wasExpanded = useRef(false);
  const toggle = useCallback(() => {
    if (!dialogRef.current?.open && inlineRef.current) {
      // Capture before the render prop can apply its expanded layout or button label.
      measuredInlineHeight.current = inlineRef.current.getBoundingClientRect().height;
      inlineScroll.current = { x: window.scrollX, y: window.scrollY };
    }
    setExpanded((value) => !value);
  }, []);

  const restoreInlineHeight = useCallback(() => {
    if (inlineRef.current && placeholderHeight.current) {
      restoreStyle(inlineRef.current.style, "height", placeholderHeight.current);
      placeholderHeight.current = null;
    }
  }, []);

  const unlockBody = useCallback(() => {
    if (!bodyLock.current) return;
    restoreStyle(document.body.style, "overflow", bodyLock.current.overflow);
    if (bodyLock.current.paddingRight) {
      restoreStyle(document.body.style, "padding-right", bodyLock.current.paddingRight);
    }
    bodyLock.current = null;
  }, []);

  useLayoutEffect(() => {
    const inline = inlineRef.current;
    const dialog = dialogRef.current;
    if (!inline || !dialog) return;

    if (expanded) {
      if (!placeholderHeight.current) {
        placeholderHeight.current = saveStyle(inline.style, "height");
        inline.style.height = `${measuredInlineHeight.current ?? inline.getBoundingClientRect().height}px`;
      }
      if (!bodyLock.current) {
        const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
        bodyLock.current = {
          overflow: saveStyle(document.body.style, "overflow"),
          paddingRight: scrollbarWidth > 0 ? saveStyle(document.body.style, "padding-right") : null,
        };
        if (scrollbarWidth > 0) {
          const currentPadding = Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0;
          document.body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
        }
        document.body.style.overflow = "hidden";
      }
      // Reparent the same portal host; React keeps the player and its timers mounted.
      if (host.parentNode !== dialog) dialog.appendChild(host);
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      buttonRef.current?.focus({ preventScroll: true });
      wasExpanded.current = true;
    } else {
      if (dialog.open) dialog.close();
      if (host.parentNode !== inline) inline.appendChild(host);
      restoreInlineHeight();
      measuredInlineHeight.current = null;
      unlockBody();
      if (wasExpanded.current) {
        buttonRef.current?.focus({ preventScroll: true });
        wasExpanded.current = false;
        // Native modal focus restoration can scroll the background despite the placeholder.
        if (inlineScroll.current) {
          window.scrollTo({ left: inlineScroll.current.x, top: inlineScroll.current.y, behavior: "instant" });
        }
        inlineScroll.current = null;
      }
    }
  }, [expanded, host, restoreInlineHeight, unlockBody]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      // Route changes and Strict Mode cleanup also release the native modal and scroll lock.
      if (dialog?.open) dialog.close();
      restoreInlineHeight();
      unlockBody();
      host.remove();
    };
  }, [host, restoreInlineHeight, unlockBody]);

  return (
    <>
      <div className="demo-viewport-inline" ref={inlineRef} />
      <dialog
        className="demo-viewport-dialog"
        ref={dialogRef}
        aria-label={`${label} walkthrough`}
        data-lenis-prevent
        onCancel={(event) => {
          event.preventDefault();
          setExpanded(false);
        }}
        onClose={(event) => {
          // Ignore a delayed close event from an earlier collapse if already reopened.
          if (!event.currentTarget.open) setExpanded(false);
        }}
      />
      {createPortal(children({ expanded, toggle, buttonRef }), host)}
    </>
  );
}
