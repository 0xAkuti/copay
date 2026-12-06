import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { TransitionLink } from "@/components/motion/TransitionLink";
import { Icon, type IconName } from "@/components/icons/Icon";
import { UseCaseArt } from "./UseCaseArt";
import "@/styles/try-examples.css";

const useCaseExamples = [
  { href: "/use-cases", label: "All use cases", caption: "Explore the walkthroughs.", art: null },
  { href: "/use-cases#risk-pool", label: "Pool a risk report", caption: "Two agents. One shared purchase.", art: "research" as const },
  { href: "/use-cases#spot-price", label: "Share a BTC quote", caption: "Buy once. Let the next agent join.", art: "market" as const },
  { href: "/use-cases#paid-feed", label: "Reuse an x402 feed", caption: "One paid response, shared again.", art: "cloud" as const },
];

export type ExampleLink = {
  href: string;
  label: string;
  caption: string;
  art?: "market" | "research" | "cloud" | null;
  icon?: IconName;
};

type Props = {
  layout?: "desktop" | "mobile";
  onSelect?: () => void;
};

export function ExamplesMenu({ label, menuLabel, examples, layout = "desktop", onSelect, triggerClassName, underlineCurrent = false, ariaCurrent, leading, isCurrent }: Props & {
  label: string;
  menuLabel: string;
  examples: readonly ExampleLink[];
  triggerClassName: string;
  underlineCurrent?: boolean;
  ariaCurrent?: "page" | "location";
  leading?: ReactNode;
  isCurrent: (href: string) => boolean;
}) {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const pendingFocus = useRef<number | null>(null);
  const hoverClose = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickPointer = useRef<string | null>(null);
  const [open, setOpen] = useState(false);

  function cancelHoverClose() {
    if (hoverClose.current !== null) clearTimeout(hoverClose.current);
    hoverClose.current = null;
  }

  useEffect(() => {
    cancelHoverClose();
    setOpen(false);
  }, [pathname, search, hash]);
  useEffect(() => cancelHoverClose, []);

  useEffect(() => {
    if (!open) return;
    if (pendingFocus.current !== null) {
      linkRefs.current[pendingFocus.current]?.focus();
      pendingFocus.current = null;
    }
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    function escapeHover(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      cancelHoverClose();
      setOpen(false);
      if (rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", escapeHover);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", escapeHover);
    };
  }, [open]);

  function focusLink(index: number) {
    if (open) linkRefs.current[index]?.focus();
    else {
      pendingFocus.current = index;
      setOpen(true);
    }
  }

  function closeWithFocus() {
    cancelHoverClose();
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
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
    const destination = new URL(event.currentTarget.href, window.location.href);
    setOpen(false);
    onSelect?.();
    event.currentTarget.closest("dialog")?.close();
    // Router navigation also updates the selected example when only the hash changes.
    if (destination.pathname === pathname && destination.search === search) {
      event.preventDefault();
      navigate(destination.pathname + destination.search + destination.hash);
      requestAnimationFrame(() => {
        const target = destination.hash
          ? document.getElementById(destination.hash.slice(1))
          : document.querySelector<HTMLElement>("main");
        if (!target) return;
        if (!target.hasAttribute("tabindex") && target.tagName !== "BUTTON") target.tabIndex = -1;
        target.focus({ preventScroll: true });
        if (destination.hash) target.scrollIntoView({ block: "start" });
        else window.scrollTo({ top: 0, behavior: "instant" });
      });
    }
  }

  return (
    <div
      className="try-examples"
      ref={rootRef}
      data-layout={layout}
      data-open={open || undefined}
      onPointerEnter={(event) => {
        if (layout !== "desktop" || event.pointerType !== "mouse") return;
        cancelHoverClose();
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (layout !== "desktop" || event.pointerType !== "mouse") return;
        cancelHoverClose();
        hoverClose.current = setTimeout(() => {
          if (!rootRef.current?.contains(document.activeElement)) setOpen(false);
          hoverClose.current = null;
        }, 150);
      }}
      onFocusCapture={cancelHoverClose}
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
        className={triggerClassName}
        data-current={underlineCurrent || undefined}
        aria-current={ariaCurrent}
        aria-expanded={open}
        aria-controls={`${id}-navigation`}
        onPointerDown={(event) => { clickPointer.current = event.pointerType; }}
        onClick={(event) => {
          // A mouse click after hover should keep the menu open; touch and keyboard toggle it.
          if (layout === "desktop" && event.detail > 0 && clickPointer.current === "mouse") setOpen(true);
          else setOpen((value) => !value);
        }}
        onKeyDown={handleTriggerKey}
      >
        {leading}
        {label}
        <Icon name="chevron-down" size={20} className="try-examples-chevron" />
      </button>
      <nav className="try-examples-popup" id={`${id}-navigation`} aria-label={menuLabel} hidden={!open}>
        <ul>
          {examples.map((example, index) => (
            <li key={example.href}>
              <TransitionLink
                href={example.href}
                ref={(element) => { linkRefs.current[index] = element; }}
                aria-labelledby={`${id}-title-${index}`}
                aria-describedby={`${id}-caption-${index}`}
                aria-current={isCurrent(example.href) ? "page" : undefined}
                data-overview={(!example.art && !example.icon) || undefined}
                onClick={selectExample}
                onKeyDown={(event) => handleLinkKey(event, index)}
              >
                {example.art ? <UseCaseArt kind={example.art} /> : example.icon ? <span className="try-examples-mark"><Icon name={example.icon} /></span> : <span className="try-examples-overview-icon"><Icon name="arrow-right" size={20} /></span>}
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

export function UseCasesMenu({ layout = "desktop", onSelect }: Props) {
  const { pathname, hash } = useLocation();
  return <ExamplesMenu
    label="Use cases"
    menuLabel="Use cases"
    examples={useCaseExamples}
    layout={layout}
    onSelect={onSelect}
    triggerClassName={`try-examples-trigger ${layout === "mobile" ? "type-display-m" : "type-ui"}`}
    underlineCurrent={pathname === "/use-cases"}
    isCurrent={href => `${pathname}${hash}` === href}
  />;
}
