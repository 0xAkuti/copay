import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { TransitionLink } from "@/components/motion/TransitionLink";
import { Icon } from "@/components/icons/Icon";
import { UseCaseArt } from "./UseCaseArt";
import "@/styles/try-examples.css";

const examples = [
  { href: "/use-cases#risk-pool", label: "Pool a risk report", caption: "Two agents. One shared purchase.", art: "research" },
  { href: "/use-cases#spot-price", label: "Share a BTC quote", caption: "Buy once. Let the next agent join.", art: "market" },
  { href: "/use-cases#paid-feed", label: "Reuse an x402 feed", caption: "One paid response, shared again.", art: "cloud" },
] as const;

type Props = {
  variant?: "primary" | "secondary";
  className?: string;
  placement?: "above" | "below";
  onSelect?: () => void;
};

export function TryExamples({ variant = "secondary", className = "", placement = "below", onSelect }: Props) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const pendingFocus = useRef<number | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (pendingFocus.current !== null) {
      linkRefs.current[pendingFocus.current]?.focus();
      pendingFocus.current = null;
    }
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function focusLink(index: number) {
    if (open) linkRefs.current[index]?.focus();
    else {
      pendingFocus.current = index;
      setOpen(true);
    }
  }

  function closeWithFocus() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusLink(event.key === "ArrowDown" ? 0 : examples.length - 1);
    }
  }

  function handleLinkKey(event: KeyboardEvent<HTMLAnchorElement>, index: number) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = index + (event.key === "ArrowDown" ? 1 : -1);
      linkRefs.current[(next + examples.length) % examples.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      linkRefs.current[event.key === "Home" ? 0 : examples.length - 1]?.focus();
    }
  }

  function selectExample(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.currentTarget.target && event.currentTarget.target !== "_self") return;
    const dialog = event.currentTarget.closest("dialog");
    setOpen(false);
    dialog?.close();
    onSelect?.();
  }

  return (
    <div
      className={`try-examples ${className}`}
      ref={rootRef}
      data-placement={placement}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeWithFocus();
        }
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className={`btn btn-${variant} type-ui try-examples-trigger`}
        aria-expanded={open}
        aria-controls={`${id}-navigation`}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKey}
      >
        Try Examples
        <Icon name="chevron-down" size={20} className="try-examples-chevron" />
      </button>
      <nav className="try-examples-popup" id={`${id}-navigation`} aria-label="Try an example" hidden={!open}>
        <ul>
          {examples.map((example, index) => (
            <li key={example.href}>
              <TransitionLink
                href={example.href}
                ref={(element) => { linkRefs.current[index] = element; }}
                aria-labelledby={`${id}-title-${index}`}
                aria-describedby={`${id}-caption-${index}`}
                onClick={selectExample}
                onKeyDown={(event) => handleLinkKey(event, index)}
              >
                <UseCaseArt kind={example.art} />
                <span>
                  <span id={`${id}-title-${index}`} className="try-examples-title">{example.label}</span>
                  <span id={`${id}-caption-${index}`} className="try-examples-caption">{example.caption}</span>
                </span>
              </TransitionLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
