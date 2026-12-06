import type { ReactElement } from "react";

// Service symbols are used when an API provider has no published brand asset.
// They describe the endpoint; they are not invented provider logos.
const symbols = {
  market: <><path d="M3 20H21M5 15L10 10L14 13L21 5M16 5H21V10" /><path d="M5 18V20M11 16V20M17 13V20" /></>,
  news: <><rect x="3" y="4" width="18" height="16" /><path d="M7 8H11V12H7ZM15 8H17M15 12H17M7 16H17" /></>,
  audit: <><path d="M14 3H4V21H20V9L14 3M14 3V9H20M8 15L11 18L16 13" /></>,
  risk: <><path d="M3 12H7L10 5L14 19L17 12H21" /><path d="M4 5V3H8M16 3H20V5M4 19V21H8M16 21H20V19" /></>,
  security: <><path d="M12 3L20 6V12C20 16 16 19 12 21C8 19 4 16 4 12V6L12 3Z" /><path d="M8 12L11 15L16 10" /></>,
  payment: <><rect x="3" y="5" width="18" height="14" /><path d="M3 9H21M7 15H10M14 14L16 16L20 12" /></>,
  opportunity: <><path d="M8 3H16V9C16 12 14 14 12 14C10 14 8 12 8 9V3ZM8 5H4V8C4 10 6 11 8 11M16 5H20V8C20 10 18 11 16 11M12 14V20M7 21H17" /></>,
  swap: <><path d="M3 7H21M17 3L21 7L17 11M21 17H3M7 13L3 17L7 21" /></>,
  inference: <><rect x="6" y="6" width="12" height="12" /><path d="M10 10H14V14H10ZM9 3V6M15 3V6M9 18V21M15 18V21M3 9H6M3 15H6M18 9H21M18 15H21" /></>,
  creative: <><path d="M4 20L5 15L16 4L20 8L9 19L4 20ZM13 7L17 11M4 4H8M6 2V6M17 18H21M19 16V20" /></>,
  report: <><path d="M14 3H4V21H20V9L14 3M14 3V9H20M8 12H12M8 16H16" /></>,
  api: <path d="M8 6L2 12L8 18M16 6L22 12L16 18M14 8L10 16" />,
} satisfies Record<string, ReactElement>;

function serviceKind(text: string, tags: readonly string[]): keyof typeof symbols {
  if (/hackathon|contest|bount(?:y|ies)|scoutbook/.test(text)) return "opportunity";
  if (/payment check|payto|payee|paidcheck/.test(text)) return "payment";
  if (/audit|revenue|creditor|chapter/.test(text)) return "audit";
  if (/manipulation|crash|holdfast|bunker|naysayer|verdict/.test(text)) return "security";
  if (/risk|health report|pool stress/.test(text)) return "risk";
  if (/sentiment|news|headline/.test(text) || tags.includes("news")) return "news";
  if (/quote|pre-trade|divergence|spread-agent/.test(text)) return "swap";
  if (/chat|completion|inference/.test(text) || tags.includes("inference")) return "inference";
  if (/haiku|fortune|poem/.test(text)) return "creative";
  if (/market|price|snapshot|pool/.test(text) || tags.includes("market-data")) return "market";
  if (/report|brief|research/.test(text)) return "report";
  return "api";
}

export function ProviderServiceIcon({ url, title, description = "", tags = [] }: {
  url: string;
  title: string;
  description?: string;
  tags?: readonly string[];
}) {
  const kind = serviceKind(`${title} ${description} ${url}`.toLowerCase(), tags);
  return <svg className="catalog-provider-service-icon" data-service-icon={kind} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false">{symbols[kind]}</svg>;
}
