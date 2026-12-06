import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Mark } from "@/components/brand/Logo";
import type { DemoFrame, DemoScenario } from "@/content/agent-demo";
import "@/styles/agent-stage.css";

function AgentGlyph({ glyph }: { glyph: number }) {
  return (
    <svg viewBox="0 0 56 56" fill="none" aria-hidden="true">
      {glyph % 3 === 0 ? (
        <>
          <path d="M12 17H44V43H12Z" />
          <path d="M28 17V8M23 8H33M6 25V35M50 25V35" />
          <path d="M21 36H35" />
          <path d="M20 25H24V29H20ZM32 25H36V29H32Z" fill="currentColor" />
        </>
      ) : glyph % 3 === 1 ? (
        <>
          <path d="M10 25 19 14H37L46 25V41H10Z" />
          <path d="M22 14 18 7M34 14 38 7M17 47H39" />
          <path d="M17 25H39V32H17Z" />
          <path d="M24 25V32M32 25V32M25 37H31" />
        </>
      ) : (
        <>
          <rect x="11" y="16" width="34" height="28" rx="7" />
          <path d="M28 16V9M7 25V35M49 25V35" />
          <circle cx="28" cy="7" r="2" />
          <circle cx="22" cy="27" r="2" fill="currentColor" />
          <circle cx="34" cy="27" r="2" fill="currentColor" />
          <path d="M21 35Q28 41 35 35" />
        </>
      )}
    </svg>
  );
}

type StageFrame = Pick<DemoFrame, "phase" | "hub" | "provider" | "agents">;
type StageScenario = Pick<DemoScenario, "resource" | "request" | "parameters" | "actors">;

function Wires({ frame, count, height, actorCenters }: { frame: StageFrame; count: number; height: number; actorCenters: number[] }) {
  const returning = ["deliver", "reuse", "owned"].includes(frame.phase);
  const providerActive = frame.phase === "acquire";
  const center = height / 2;
  // Use the rendered card centers so compact presentation cards and taller copy stay connected.
  const desktop = actorCenters.length === count ? actorCenters
    : (count === 2 ? [-66, 66] : [-132, 0, 132]).map((offset) => center + offset);
  const mobile = count === 2 ? [90, 270] : [60, 180, 300];
  return (
    <>
      <svg className="agent-stage-wires agent-stage-desktop" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {desktop.map((y, index) => (
          <g key={index} className={frame.agents[index]?.active ? "is-active" : ""}>
            <path className="agent-stage-wire" d={`M290 ${y} C440 ${y} 430 ${center} 600 ${center}`} />
            <path className={`agent-stage-packet ${returning ? "is-returning" : ""}`} d={`M290 ${y} C440 ${y} 430 ${center} 600 ${center}`} />
          </g>
        ))}
        <g className={providerActive ? "is-active" : ""}>
          <path className="agent-stage-wire" d={`M600 ${center}H880`} />
          <path className="agent-stage-packet" d={`M600 ${center}H880`} />
        </g>
      </svg>
      <svg className="agent-stage-wires agent-stage-mobile" viewBox="0 0 360 640" preserveAspectRatio="none" aria-hidden="true">
        {mobile.map((x, index) => (
          <g key={x} className={frame.agents[index]?.active ? "is-active" : ""}>
            <path className="agent-stage-wire" d={`M${x} 190V245Q${x} 280 180 352`} />
            <path className={`agent-stage-packet ${returning ? "is-returning" : ""}`} d={`M${x} 190V245Q${x} 280 180 352`} />
          </g>
        ))}
        <g className={providerActive ? "is-active" : ""}>
          <path className="agent-stage-wire" d="M180 352V563.2" />
          <path className="agent-stage-packet" d="M180 352V563.2" />
        </g>
      </svg>
    </>
  );
}

export function AgentStage({ scenario, frame, playing }: {
  scenario: StageScenario;
  frame: StageFrame;
  playing: boolean;
}) {
  const arenaRef = useRef<HTMLDivElement>(null);
  const actorsRef = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState({ height: 420, actorCenters: [] as number[] });

  useLayoutEffect(() => {
    const arena = arenaRef.current;
    const actors = actorsRef.current;
    if (!arena || !actors) return;
    const update = () => {
      const arenaBox = arena.getBoundingClientRect();
      if (arenaBox.height <= 0) return;
      const actorCenters = Array.from(actors.children, (actor) => {
        const box = actor.getBoundingClientRect();
        return box.top + box.height / 2 - arenaBox.top;
      });
      setGeometry((current) => current.height === arenaBox.height
        && current.actorCenters.length === actorCenters.length
        && current.actorCenters.every((center, index) => center === actorCenters[index])
        ? current : { height: arenaBox.height, actorCenters });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(arena);
    for (const actor of actors.children) observer.observe(actor);
    return () => observer.disconnect();
  }, [scenario.actors]);

  return (
    <div className="agent-stage" data-phase={frame.phase} data-playing={playing}>
      <div className="agent-stage-topline">
        <span className="agent-stage-kicker">A shared route</span>
        <span className="agent-stage-kicker">{scenario.resource}</span>
      </div>
      <div className="agent-stage-arena" ref={arenaRef}>
        <Wires frame={frame} count={scenario.actors.length} height={geometry.height} actorCenters={geometry.actorCenters} />
        <div className="agent-stage-actors" ref={actorsRef} style={{ "--actor-count": scenario.actors.length } as CSSProperties}>
          {scenario.actors.map((actor, index) => {
            const state = frame.agents[index];
            return (
              <div className="agent-stage-actor" data-active={state.active} data-received={state.hasData} key={actor.name}>
                <div className="agent-stage-avatar"><AgentGlyph glyph={actor.glyph} /></div>
                <div className="agent-stage-identity">
                  <div className="agent-stage-name">{actor.name}</div>
                  <div className="agent-stage-role">{actor.role}</div>
                  <div className="agent-stage-status">{state.status}</div>
                  <div className="agent-stage-amount">
                    {state.amount ? state.amount.split(/(\+?\$\d+(?:\.\d+)?)/g).map((part, partIndex) => (
                      /^\+?\$/.test(part)
                        ? <span className="agent-stage-money" key={partIndex}>{part}</span>
                        : part
                    )) : "\u00a0"}
                  </div>
                </div>
                <span className="agent-stage-receipt" aria-label={state.hasData ? "Response received" : undefined} aria-hidden={!state.hasData}>
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 10 8 13 15 6" /></svg>
                </span>
              </div>
            );
          })}
        </div>
        <div className="agent-stage-hub">
          <div className="agent-stage-orbit" aria-hidden="true" />
          <div className="agent-stage-hub-core">
            <Mark size={39} />
            <strong>CoPay</strong>
            <span>{frame.hub}</span>
          </div>
          <span className="agent-stage-hub-caption">One shared purchase</span>
        </div>
        <div className="agent-stage-provider" data-active={frame.phase === "acquire"}>
          <svg className="agent-stage-server" viewBox="0 0 56 56" fill="none" aria-hidden="true">
            <path d="M10 9H46V22H10ZM10 28H46V41H10ZM28 41V49M18 49H38" />
            <path d="M17 15H20M17 34H20M27 15H39M27 34H39" />
          </svg>
          <div><strong>Data provider</strong><span>{frame.provider}</span></div>
        </div>
      </div>
      <div className="agent-stage-request">
        <span className="agent-stage-kicker">Same destination</span>
        <code>{scenario.request}<span>{scenario.parameters ? ` / ${scenario.parameters}` : ""}</span></code>
      </div>
    </div>
  );
}
