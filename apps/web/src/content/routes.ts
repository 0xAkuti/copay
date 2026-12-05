// Page names shared by document titles and the existing page transition.
const pages: Record<string, string> = {
  "/": "Home",
  "/how-it-works": "How it works",
  "/economics": "Economics",
  "/use-cases": "Use cases",
  "/faq": "FAQ",
};
export function routeNames(): Record<string, string> {
  return { ...pages };
}
