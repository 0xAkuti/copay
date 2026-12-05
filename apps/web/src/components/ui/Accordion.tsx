"use client";

import { useId, useState, type MouseEvent } from "react";
import { Icon } from "@/components/icons/Icon";

type Item = { question: string; answer: string };

/**
 * Accordion with a ruled row per question. Pointer clicks animate open/close;
 * keyboard toggles (Enter/Space) open instantly.
 */
export function Accordion({ items }: { items: Item[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [instant, setInstant] = useState(false);
  const baseId = useId();

  const toggle = (i: number, e: MouseEvent<HTMLButtonElement>) => {
    // detail === 0 means the click came from the keyboard.
    setInstant(e.detail === 0);
    setOpen((cur) => (cur === i ? null : i));
  };

  return (
    <div className="border-t border-line">
      {items.map((item, i) => {
        const isOpen = open === i;
        const btnId = `${baseId}-q${i}`;
        const panelId = `${baseId}-a${i}`;
        return (
          <div key={item.question} className="border-b border-line">
            <h3>
              <button
                type="button"
                id={btnId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={(e) => toggle(i, e)}
                className={`type-title flex min-h-16 w-full items-center justify-between gap-6 py-4 text-left transition-colors duration-(--duration-fast) ${
                  isOpen ? "text-ink" : "text-ink-muted hover:text-ink"
                }`}
              >
                {item.question}
                <Icon
                  name={isOpen ? "minus" : "plus"}
                  className="shrink-0 text-ink"
                />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={btnId}
              className="accordion-panel"
              data-open={isOpen}
              data-instant={instant}
              inert={!isOpen}
            >
              <div className="overflow-hidden">
                <p className="type-body measure-body pb-6 text-ink-muted">
                  {item.answer}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
