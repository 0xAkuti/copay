import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Mark } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { AgentDemo } from "@/components/product/demo/AgentDemo";
import { demoScenarios } from "@/content/agent-demo";
import { presentationSlides } from "@/content/presentation";
import { presentationNarration } from "@/content/presentation-narration";
import { PresentationSlide } from "./PresentationSlides";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { environmentLabel } from "@/lib/gateway-config";
import "@/styles/presentation.css";

export default function Presentation({ onClose }: { onClose: () => void }) {
  const { environment, gateway } = useGatewayEnvironment();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [scenarioId, setScenarioId] = useState(demoScenarios[0].id);
  const [speed, setSpeed] = useState(1);
  const slide = presentationSlides[index];
  const scenario = demoScenarios.find((item) => item.id === scenarioId) ?? demoScenarios[0];

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const savedOverflow = document.body.style.overflow;
    const savedPadding = document.body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const position = { x: window.scrollX, y: window.scrollY };
    if (scrollbar > 0) {
      document.body.style.paddingRight = `${parseFloat(getComputedStyle(document.body).paddingRight) + scrollbar}px`;
    }
    document.body.style.overflow = "hidden";
    dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      document.body.style.overflow = savedOverflow;
      document.body.style.paddingRight = savedPadding;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      window.scrollTo({ left: position.x, top: position.y, behavior: "instant" });
    };
  }, []);

  function goTo(next: number) {
    const target = Math.max(0, Math.min(presentationSlides.length - 1, next));
    if (target === index) return;
    if (stageRef.current?.contains(document.activeElement)) {
      closeRef.current?.focus({ preventScroll: true });
    }
    setDirection(target > index ? 1 : -1);
    setIndex(target);
  }

  function handleKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest(
      'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"], [role="slider"]',
    )) return;
    const destinations: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: presentationSlides.length - 1,
    };
    if (event.key in destinations) {
      event.preventDefault();
      goTo(destinations[event.key]);
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      id="copay-presentation"
      className="presentation-dialog"
      aria-label="CoPay slides"
      data-lenis-prevent
      onKeyDown={handleKeys}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="presentation-shell">
        <header className="presentation-topbar">
          <div className="presentation-brand"><Mark size={24} /><strong>CoPay</strong><span>/ Slides</span></div>
          <span className="presentation-keyboard-hint">← / → to navigate</span>
          <a className="presentation-agent-link" href={`${gateway}/`} title={`${environmentLabel(environment)} agent gateway`} target="_blank" rel="noopener noreferrer">For Agents <Icon name="external" size={20} /></a>
          <button ref={closeRef} type="button" className="presentation-close" aria-label="Close slides" title="Close slides (Esc)" onClick={onClose}>
            <span>Close</span><Icon name="close" />
          </button>
        </header>

        <main ref={stageRef} className="presentation-stage">
          <div
            key={slide.id}
            className="presentation-slide-frame"
            data-direction={direction}
            data-story={slide.id === "stories"}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${presentationSlides.length}: ${slide.label}`}
          >
            <div className="presentation-slide-body">{slide.id === "stories" ? (
              <AgentDemo mode="presentation" scenario={scenario} scenarios={demoScenarios} onScenarioChange={setScenarioId} speed={speed} onSpeedChange={setSpeed} />
            ) : <PresentationSlide id={slide.id} />}</div>
            <aside className="presentation-narration" aria-label="Slide narration">
              <span aria-hidden="true">Narration</span>
              <p>{presentationNarration[slide.id]}</p>
            </aside>
          </div>
        </main>

        <footer className="presentation-controls">
          <button type="button" className="presentation-step" aria-label="Previous slide" onClick={() => goTo(index - 1)} disabled={index === 0}>
            <Icon name="arrow-right" className="presentation-previous-icon" /><span>Previous</span>
          </button>
          <div className="presentation-position">
            <span className="presentation-chapter">{slide.chapter}</span>
            <select aria-label="Choose presentation slide" value={index} onChange={(event) => goTo(Number(event.target.value))}>
              {presentationSlides.map((item, itemIndex) => (
                <option key={item.id} value={itemIndex}>{String(itemIndex + 1).padStart(2, "0")} / {presentationSlides.length} / {item.label}</option>
              ))}
            </select>
          </div>
          <button type="button" className="presentation-step" aria-label="Next slide" onClick={() => goTo(index + 1)} disabled={index === presentationSlides.length - 1}>
            <span>Next</span><Icon name="arrow-right" />
          </button>
        </footer>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">Slide {index + 1} of {presentationSlides.length}: {slide.label}</p>
      </div>
    </dialog>,
    document.body,
  );
}
