import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons/Icon";
import "@/styles/activity-table-frame.css";

type SavedStyle = { value: string; priority: string };
type ScrollPosition = { x: number; y: number; left: number; top: number };

function saveStyle(style: CSSStyleDeclaration, property: string): SavedStyle {
  return { value: style.getPropertyValue(property), priority: style.getPropertyPriority(property) };
}

function restoreStyle(style: CSSStyleDeclaration, property: string, saved: SavedStyle) {
  if (saved.value) style.setProperty(property, saved.value, saved.priority);
  else style.removeProperty(property);
}

function ExpandIcon({ expanded = false }: { expanded?: boolean }) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={expanded ? "M3 8H8V3M16 3V8H21M21 16H16V21M8 21V16H3" : "M8 3H3V8M16 3H21V8M21 16V21H16M8 21H3V16"} />
  </svg>;
}

export function ActivityTableFrame({ id, className = "", title, description, controls, children, empty, hasRows = true, expandHost, onRefresh, refreshing = false }: {
  id?: string;
  className?: string;
  title: string;
  description?: ReactNode;
  controls?: ReactNode;
  children: ReactNode;
  empty?: ReactNode;
  hasRows?: boolean;
  expandHost?: HTMLElement | null;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const headingId = useId();
  const dialogHeadingId = `${headingId}-expanded`;
  const descriptionId = `${headingId}-description`;
  const [expanded, setExpanded] = useState(false);
  const inlineRef = useRef<HTMLDivElement>(null);
  const expandedRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const positionRef = useRef<ScrollPosition | null>(null);

  useLayoutEffect(() => {
    const region = inlineRef.current;
    const table = region?.querySelector("table");
    if (!region || !table || !hasRows) {
      region?.style.removeProperty("--activity-table-collapsed-height");
      region?.style.removeProperty("--activity-table-header-height");
      expandedRef.current?.style.removeProperty("--activity-table-header-height");
      return;
    }
    const rows = Array.from(table.tBodies).flatMap(body => Array.from(body.rows));
    const visibleRows = rows.slice(0, 10);
    const measure = () => {
      const headerHeight = table.tHead?.getBoundingClientRect().height ?? 0;
      const rowHeight = visibleRows.reduce((height, row) => height + row.getBoundingClientRect().height, 0);
      const style = getComputedStyle(region);
      const borders = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
      region.style.setProperty("--activity-table-header-height", `${headerHeight}px`);
      expandedRef.current?.style.setProperty("--activity-table-header-height", `${headerHeight}px`);
      region.style.setProperty("--activity-table-collapsed-height", `${Math.ceil(headerHeight + rowHeight + borders) + 1}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    if (table.tHead) observer.observe(table.tHead);
    visibleRows.forEach(row => observer.observe(row));
    return () => observer.disconnect();
  }, [children, hasRows]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!expanded || !dialog?.isConnected) return;
    const position = positionRef.current;
    const inline = inlineRef.current;
    const opener = expandRef.current;
    const overflow = saveStyle(document.body.style, "overflow");
    const padding = saveStyle(document.body.style, "padding-right");
    const scrollbar = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    if (scrollbar > 0) {
      const currentPadding = parseFloat(getComputedStyle(document.body).paddingRight) || 0;
      document.body.style.paddingRight = `${currentPadding + scrollbar}px`;
    }
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    const headerHeight = inline?.style.getPropertyValue("--activity-table-header-height");
    if (headerHeight) expandedRef.current?.style.setProperty("--activity-table-header-height", headerHeight);
    if (position && expandedRef.current) {
      expandedRef.current.scrollLeft = position.left;
      expandedRef.current.scrollTop = position.top;
    }
    return () => {
      if (dialog.open) dialog.close();
      restoreStyle(document.body.style, "overflow", overflow);
      restoreStyle(document.body.style, "padding-right", padding);
      // A route unmount releases the lock without overriding the destination's focus or scroll.
      if (inline?.isConnected) {
        if (position) {
          inline.scrollLeft = position.left;
          inline.scrollTop = position.top;
        }
        if (opener?.isConnected && !opener.disabled) opener.focus({ preventScroll: true });
        else inline.focus({ preventScroll: true });
        if (position) window.scrollTo({ left: position.x, top: position.y, behavior: "instant" });
      }
    };
  }, [expanded]);

  function expand() {
    positionRef.current = {
      x: window.scrollX,
      y: window.scrollY,
      left: inlineRef.current?.scrollLeft ?? 0,
      top: inlineRef.current?.scrollTop ?? 0,
    };
    setExpanded(true);
  }

  const relocateExpand = expandHost !== undefined;
  const refreshButton = onRefresh && <button type="button" className="catalog-activity-table-toggle" aria-label={`${refreshing ? "Refreshing" : "Refresh"} ${title}`} title={refreshing ? "Refreshing activity…" : "Refresh activity now · Auto-updates every 30 seconds while visible"} disabled={refreshing} onClick={onRefresh}><span className={refreshing ? "catalog-activity-refresh-spinning" : undefined}><Icon name="reuse" /></span></button>;
  const expandButton = <button ref={expandRef} type="button" className={`catalog-activity-table-toggle${relocateExpand ? " catalog-toolbar-icon" : ""}`} aria-label={`Expand ${title}`} title={`Expand ${title}`} aria-haspopup="dialog" aria-expanded={expanded} disabled={!hasRows} onClick={expand}><ExpandIcon /></button>;

  return <section id={id} className={`catalog-activity-section catalog-activity-table-frame ${className}`} aria-labelledby={headingId}>
    {relocateExpand ? <>
      <h3 id={headingId} className="sr-only">{title}</h3>
      {expandHost ? createPortal(expandButton, expandHost) : null}
    </> : <div className="catalog-activity-table-toolbar">
      <div className="catalog-activity-table-heading">
        <h3 id={headingId} className="type-heading">{title}</h3>
        {description && <div className="type-small text-ink-muted">{description}</div>}
      </div>
      <div className="catalog-activity-table-actions">{refreshButton}{expandButton}</div>
    </div>}
    <div ref={inlineRef} className="catalog-activity-table-region" role="region" aria-label={title} tabIndex={0} data-lenis-prevent>
      {hasRows ? children : empty}
    </div>
    {expanded && <dialog
      ref={dialogRef}
      className="catalog-activity-table-dialog"
      aria-labelledby={dialogHeadingId}
      aria-describedby={description ? descriptionId : undefined}
      data-lenis-prevent
      onCancel={event => { event.preventDefault(); setExpanded(false); }}
      onClose={event => {
        const dialog = event.currentTarget;
        if (dialog.isConnected && dialogRef.current === dialog && !dialog.open) setExpanded(false);
      }}
    >
      <div className="catalog-activity-table-toolbar">
        <div className="catalog-activity-table-heading">
          <h2 id={dialogHeadingId} className="type-heading">{title}</h2>
          {description && <div id={descriptionId} className="type-small text-ink-muted">{description}</div>}
        </div>
        {controls && <div className="catalog-activity-table-controls">{controls}</div>}
        <div className="catalog-activity-table-actions">
          {refreshButton}
          <button ref={closeRef} type="button" className="catalog-activity-table-toggle" aria-label={`Close expanded ${title}`} title={`Close expanded ${title} (Esc)`} onClick={() => setExpanded(false)}><ExpandIcon expanded /></button>
        </div>
      </div>
      <div ref={expandedRef} className="catalog-activity-table-region" role="region" aria-label={title} tabIndex={0} data-lenis-prevent>
        {hasRows ? children : empty}
      </div>
    </dialog>}
  </section>;
}
