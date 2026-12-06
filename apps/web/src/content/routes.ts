// Page names shared by document titles and the existing page transition.
const pages: Record<string, string> = {
  "/welcome": "Home",
  "/how-it-works": "How it works",
  "/economics": "Economics",
  "/use-cases": "Use cases",
  "/faq": "FAQ",
  "/catalog": "CoPay Catalog",
  "/catalog/connect": "Use with AI",
  "/catalog/add": "Add your x402",
  "/catalog/activity": "Gateway activity",
};
export function routeNames(): Record<string, string> {
  return { ...pages };
}
