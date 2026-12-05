import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import "@/styles/playback-speed.css";

const SPEEDS = [0.5, 1, 1.5, 2];

export function PlaybackSpeed({ speed, onSpeedChange }: {
  speed: number;
  onSpeedChange: (speed: number) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedIndex = Math.max(0, SPEEDS.indexOf(speed));
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  function openMenu(index = selectedIndex) {
    setActiveIndex(index);
    setOpen(true);
  }

  function choose(index: number) {
    onSpeedChange(SPEEDS[index]);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (open) setActiveIndex((index) => Math.min(SPEEDS.length - 1, index + 1));
        else openMenu();
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) setActiveIndex((index) => Math.max(0, index - 1));
        else openMenu();
        break;
      case "Home":
      case "End":
        event.preventDefault();
        openMenu(event.key === "Home" ? 0 : SPEEDS.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) choose(activeIndex);
        else openMenu();
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  }

  return (
    <div className="playback-speed" ref={rootRef}>
      <span className="playback-speed-label" aria-hidden="true">Speed</span>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className="playback-speed-trigger"
        aria-label={`Playback speed: ${speed}×`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
        onClick={() => open ? setOpen(false) : openMenu()}
        onKeyDown={handleKeyDown}
      >
        <span>{speed}×</span>
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
          <path d="M5 7.5 10 12.5 15 7.5" />
        </svg>
      </button>
      <ul id={`${id}-options`} className="playback-speed-options" role="listbox" aria-label="Playback speed options" hidden={!open}>
        {SPEEDS.map((value, index) => (
          <li
            id={`${id}-option-${index}`}
            key={value}
            role="option"
            aria-selected={speed === value}
            data-active={index === activeIndex}
            onPointerMove={() => setActiveIndex(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            <span>{value}×</span>
            {speed === value ? (
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M4 10 8 14 16 6" /></svg>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
