import { UseCaseArt } from "../UseCaseArt";
import { useCases } from "@/content/use-cases";
import "@/styles/demo-scenario-switch.css";

type Props = {
  scenarios: readonly { id: string; label: string }[];
  selectedId: string;
  onSelect: (id: string) => void;
};

export function DemoScenarioSwitch({ scenarios, selectedId, onSelect }: Props) {
  return (
    <div className="demo-scenario-switch" role="group" aria-label="Choose walkthrough example">
      {scenarios.map((scenario) => (
        <button
          key={scenario.id}
          type="button"
          className="demo-scenario-switch-button"
          aria-pressed={selectedId === scenario.id}
          onClick={() => onSelect(scenario.id)}
        >
          <UseCaseArt kind={useCases.find((example) => example.id === scenario.id)!.visual} />
          <span>{scenario.label}</span>
        </button>
      ))}
    </div>
  );
}
