import type { DemoFrame } from "@/content/agent-demo";

const paths: Record<DemoFrame["phase"], string> = {
  request: "M12 3H4V21H16V16M8 7H11M8 11H10M14 8H21M18 5L21 8L18 11",
  match: "M3 5H7L14 12H21M3 19H7L14 12M3 12H14M18 9L21 12L18 15",
  wait: "M12 3A9 9 0 1 1 12 21A9 9 0 1 1 12 3M12 7V12L16 16",
  acquire: "M12 3V15M8 11L12 15L16 11M4 16V21H20V16",
  deliver: "M3 12H10L17 5H21M10 12L17 19H21M10 12H21M18 2L21 5L18 8M18 16L21 19L18 22",
  reuse: "M20 9A8 8 0 0 0 6 6L3 9M3 4V9H8M4 15A8 8 0 0 0 18 18L21 15M16 15H21V20",
  owned: "M14 3H4V21H20V9L14 3M14 3V9H20M8 15L11 18L16 13",
};

export function DemoStepIcon({ phase }: { phase: DemoFrame["phase"] }) {
  return (
    <svg
      className="demo-step-icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[phase]} />
    </svg>
  );
}
