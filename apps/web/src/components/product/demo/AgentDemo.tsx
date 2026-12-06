import { useEffect, useState, type ComponentProps, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { AgentStage } from "./AgentStage";
import { DemoStepIcon } from "./DemoStepIcon";
import { PlaybackSpeed } from "./PlaybackSpeed";
import { DemoViewport } from "./DemoViewport";
import { PlaybackIcon } from "./PlaybackIcon";
import { DemoScenarioSwitch } from "./DemoScenarioSwitch";
import type { DemoScenario } from "@/content/agent-demo";
import "@/styles/agent-demo.css";
import "@/styles/demo-viewport.css";
import "@/styles/demo-presentation.css";

const FRAME_MS = 6000;

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false">
      <path d={expanded
        ? "M3 8H8V3M16 3V8H21M21 16H16V21M8 21V16H3"
        : "M8 3H3V8M16 3H21V8M21 16V21H16M8 21H3V16"} />
    </svg>
  );
}

function StepArrow({ previous = false }: { previous?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false">
      <path d="M5 12H19M13 6L19 12L13 18" transform={previous ? "rotate(180 12 12)" : undefined} />
    </svg>
  );
}

export function AgentDemo({ scenario, scenarios, onScenarioChange, speed, onSpeedChange, mode = "inline" }: {
  scenario: DemoScenario;
  scenarios: readonly Pick<DemoScenario, "id" | "label">[];
  onScenarioChange: (id: string) => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  mode?: "inline" | "presentation";
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState(scenario.id);
  const presentation = mode === "presentation";

  // Reset the story before rendering its new frames, keeping the viewport and focus mounted.
  if (selectedScenario !== scenario.id) {
    setSelectedScenario(scenario.id);
    setIndex(0);
    setPlaying(false);
    setShowLog(false);
  }
  const frame = scenario.frames[selectedScenario === scenario.id ? index : 0];
  const last = index === scenario.frames.length - 1;
  const playbackLabel = playing ? "Pause story" : last ? "Replay story" : index === 0 ? "Play story" : "Continue story";

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    const pauseWhenHidden = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      query.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (last) setPlaying(false);
      else setIndex((current) => current + 1);
    }, FRAME_MS / speed);
    return () => window.clearTimeout(timer);
  }, [index, last, playing, speed]);

  function seek(next: number) {
    setPlaying(false);
    setIndex(Math.min(scenario.frames.length - 1, Math.max(0, next)));
  }

  function togglePlayback() {
    if (last && !playing) setIndex(0);
    setPlaying((current) => !current);
  }

  function renderDemo(viewport?: Parameters<ComponentProps<typeof DemoViewport>["children"]>[0]) {
    const expanded = viewport?.expanded ?? false;
    return (
        <div className="agent-demo" data-mode={mode} data-playing={playing} style={{
          "--demo-frame-duration": `${FRAME_MS / speed}ms`,
          "--demo-packet-duration": `${2000 / speed}ms`,
        } as CSSProperties}>
          <div className="demo-topline type-small">
            {presentation || expanded ? (
              <DemoScenarioSwitch scenarios={scenarios} selectedId={scenario.id} onSelect={onScenarioChange} />
            ) : (
              <span><span className="demo-status-dot" aria-hidden="true" /> Example walkthrough</span>
            )}
            <div className="demo-playback-settings">
              <PlaybackSpeed speed={speed} onSpeedChange={onSpeedChange} />
              {viewport && <div className="demo-view-control">
                <button
                  ref={viewport.buttonRef}
                  type="button"
                  className="demo-expand-button"
                  aria-label={expanded ? "Collapse walkthrough" : "Expand walkthrough"}
                  title={expanded ? "Collapse walkthrough (Esc)" : "Expand walkthrough"}
                  aria-expanded={expanded}
                  aria-haspopup={expanded ? undefined : "dialog"}
                  onClick={viewport.toggle}
                >
                  <ExpandIcon expanded={expanded} />
                </button>
              </div>}
            </div>
          </div>
          <div className="demo-player">
            <div className="demo-transport">
              <div className="demo-transport-controls">
                <Button onClick={togglePlayback}>
                  <PlaybackIcon playing={playing} replay={last} />
                  {playbackLabel}
                </Button>
                <p className="demo-step-summary type-body" aria-live={playing ? "off" : "polite"} aria-atomic="true">
                  {frame.summary}
                </p>
                <div className="demo-step-controls">
                  <button type="button" onClick={() => seek(index - 1)} disabled={index === 0} aria-label="Previous frame"><StepArrow previous /></button>
                  <span className="type-small tabular">{index + 1} / {scenario.frames.length}</span>
                  <button type="button" onClick={() => seek(index + 1)} disabled={last} aria-label="Next frame"><StepArrow /></button>
                </div>
              </div>
              <ol className="demo-timeline" aria-label="Story chapters">
                {scenario.frames.map((step, stepIndex) => (
                  <li key={step.label}>
                    <button
                      type="button"
                      onClick={() => seek(stepIndex)}
                      aria-current={stepIndex === index ? "step" : undefined}
                      aria-label={`Frame ${stepIndex + 1}: ${step.label}`}
                      className={stepIndex < index ? "is-past" : ""}
                    >
                      <span className="demo-timeline-track" aria-hidden="true"><span key={`${index}-${playing}-${speed}`} className={stepIndex === index && playing ? "is-playing" : ""} /></span>
                      <span className="demo-chapter-marker" aria-hidden="true">
                        <span className="demo-chapter-number">{String(stepIndex + 1).padStart(2, "0")}</span>
                        <DemoStepIcon phase={step.phase} />
                      </span>
                      <span className="demo-chapter-label type-small">{step.label}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
            <AgentStage scenario={scenario} frame={frame} playing={playing && !reducedMotion} />
            <div className="demo-scoreboard" aria-label="Walkthrough results">
              <div><span className="type-small">Upstream acquisitions</span><strong key={`calls-${frame.calls}`}>{String(frame.calls).padStart(2, "0")}</strong></div>
              <div><span className="type-small">Requests served</span><strong key={`served-${frame.served}`}>{String(frame.served).padStart(2, "0")}</strong></div>
              <div><span className="type-small">{frame.metric}</span><strong className="demo-score-value" key={frame.value}>{frame.value}</strong></div>
            </div>
          </div>
          {!presentation && <><div className="demo-narrative">
            <div className="demo-frame-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</div>
            <div className="demo-narrative-copy" key={index}>
              <h2 className="type-heading">{frame.title}</h2>
              <p className="type-body text-ink-muted mt-3">{frame.description}</p>
            </div>
            <button type="button" className="demo-log-toggle type-small" aria-expanded={showLog} aria-controls="demo-request-log" onClick={() => setShowLog(!showLog)}>
              {showLog ? "Hide" : "Show"} request log <span aria-hidden="true">{showLog ? "−" : "+"}</span>
            </button>
          </div>
          <div id="demo-request-log" hidden={!showLog} className="demo-request-log">
            <div><p className="type-small text-ink-muted">Request</p><code>{scenario.request}<br />{scenario.parameters}</code></div>
            <div><p className="type-small text-ink-muted">{frame.label} / simulated events</p><ol>{frame.log.map((line) => <li key={line}><code>{line}</code></li>)}</ol></div>
          </div>
          <p className="demo-footnote type-small">{reducedMotion ? "Reduced motion enabled. " : ""}Play the story or select a chapter. Timing is compressed; prices use CoPay’s default policy.</p></>}
        </div>
    );
  }

  return presentation ? renderDemo() : (
    <DemoViewport label={scenario.label}>{renderDemo}</DemoViewport>
  );
}
