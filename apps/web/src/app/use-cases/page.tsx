import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { ButtonLink } from "@/components/ui/Button";
import { UseCaseArt } from "@/components/product/UseCaseArt";
import { McpFeature } from "@/components/product/McpFeature";
import { AgentDemo } from "@/components/product/demo/AgentDemo";
import { CtaBand } from "@/components/sections/CtaBand";
import { demoScenarios } from "@/content/agent-demo";
import { useCases } from "@/content/use-cases";
import { ctaBands } from "@/content/site";

export default function UseCasesPage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const scenario = demoScenarios.find((item) => `#${item.id}` === hash) ?? demoScenarios[0];
  const scenarioId = scenario.id;
  const example = useCases.find((item) => item.id === scenarioId)!;

  return (
    <>
      <Section aria-labelledby="page-heading" space="tight">
        <div className="demo-intro">
          <div>
            <p className="type-small text-ink-muted mb-5">Use cases / The shared request, in motion</p>
            <Heading as="h1" id="page-heading" size="display-l">Meet the agents.<br />Watch them share.</Heading>
          </div>
          <p className="type-lead text-ink-muted">A few agents. One destination. Follow a request as they pool a purchase, share the response, and pass the savings back.</p>
        </div>
        <div className="demo-scenarios" role="group" aria-label="Choose a demo scenario">
          {demoScenarios.map((item) => (
            <button
              key={item.id}
              id={item.id}
              type="button"
              className="demo-scenario"
              aria-pressed={scenarioId === item.id}
              aria-controls="agent-story"
              onClick={() => navigate(`/use-cases#${item.id}`, { replace: true })}
            >
              <UseCaseArt kind={useCases.find((entry) => entry.id === item.id)!.visual} />
              <span><span className="demo-scenario-title type-ui">{item.label}</span><small>{item.caption}</small></span>
            </button>
          ))}
        </div>
        <div id="agent-story">
          <AgentDemo
            scenario={scenario}
            scenarios={demoScenarios}
            onScenarioChange={(id) => navigate(`/use-cases#${id}`, { replace: true })}
            speed={playbackSpeed}
            onSpeedChange={setPlaybackSpeed}
          />
        </div>
      </Section>
      <Section aria-labelledby="example-details-heading" space="tight">
        <p className="type-small product-section-label text-ink-muted">Behind this story / {example.evidence}</p>
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <Heading id="example-details-heading" reveal={false}>The request behind the ride.</Heading>
            <p className="type-body mt-6 text-ink-muted">{example.body}</p>
            <p className="type-body mt-4 text-ink-muted">{example.availability}</p>
            {scenarioId === "risk-pool" && <p className="type-small mt-4 text-ink-muted">The pooled purchase follows the SDK test fixture. Alice’s reuse and Chud’s repeat request extend it with CoPay’s tested rebate and ownership behavior.</p>}
            <div className="mt-8"><ButtonLink href="/economics" variant="secondary">Explore the pricing</ButtonLink></div>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <dl>
              {[
                ["CoPay request", example.request],
                ["Parameters", example.parameters],
                ["Accepted response age", example.age],
                ["Maximum wait", example.wait],
                ["Payment rail", example.rail],
              ].map(([key, value]) => (
                <div key={key} className="product-meta">
                  <dt className="type-ui text-ink-muted">{key}</dt>
                  <dd className="type-ui min-w-0 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="type-body mt-6 text-ink-muted">{example.boundary}</p>
            <p className="type-small mt-4 text-ink-muted">Matching requests share only when the provider permits reuse. Rebates are account credits; original service fees stay unchanged.</p>
          </div>
        </div>
      </Section>
      <McpFeature />
      <CtaBand content={ctaBands.home} />
    </>
  );
}
