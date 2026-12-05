import { useEffect } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router";
import FaqPage from "@/app/faq/page";
import NotFoundPage from "@/app/not-found";
import HomePage from "@/app/page";
import HowItWorksPage from "@/app/how-it-works/page";
import EconomicsPage from "@/app/economics/page";
import UseCasesPage from "@/app/use-cases/page";
import { PageTransitionProvider } from "@/components/motion/PageTransition";
import { RevealController } from "@/components/motion/RevealController";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { Footer } from "@/components/sections/Footer";
import { Header } from "@/components/sections/Header";
import { HeroVideo } from "@/components/sections/home/HeroVideo";
import { ButtonLink } from "@/components/ui/Button";
import { routeNames } from "@/content/routes";
import { preloader, site } from "@/content/site";
import { revealReady } from "@/lib/motion/scroll-state";

const descriptions: Record<string, string> = {
  "/": site.description,
  "/how-it-works":
    "Follow a request through matching, pooling, acquisition, and eligible response reuse.",
  "/economics":
    "Explore illustrative cost sharing and freshness pricing for AI agent data requests.",
  "/use-cases":
    "See how market data, weather, and research requests could benefit from data carpooling.",
  "/faq":
    "Answers about data carpooling, request matching, freshness, permissions, and costs.",
};

function DocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const page = routeNames()[pathname];
    document.title =
      pathname === "/"
        ? `${site.name} — Data carpooling for AI agents`
        : `${page ?? "Page not found"} | ${site.name}`;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", descriptions[pathname] ?? site.description);
  }, [pathname]);
  return null;
}

// Anchor destinations must settle after the existing page curtain and heading reveals.
function RouteAnchor() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    let alive = true;
    let frame = 0;
    document.fonts.ready.then(revealReady).then(() => {
      if (!alive) return;
      frame = requestAnimationFrame(() => {
        if (!alive) return;
        let id: string;
        try {
          id = decodeURIComponent(hash.slice(1));
        } catch {
          return;
        }
        document.getElementById(id)?.scrollIntoView({ block: "start" });
      });
    });
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [pathname, hash]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <DocumentTitle />
      <RouteAnchor />
      <a
        href="#main"
        className="type-ui sr-only z-50 bg-ink px-4 py-3 text-paper focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
      >
        Skip to content
      </a>
      <PageTransitionProvider
        names={routeNames()}
        brand={site.name}
        preloaderLabel={preloader.label}
      >
        <Header
          bookCall={
            <span className="flex items-center gap-3">
              <ButtonLink href="/economics#calculator-heading" variant="secondary">
                Try the model
              </ButtonLink>
              <HeroVideo placement="nav" />
            </span>
          }
          bookCallMenu={
            <span className="grid gap-3">
              <ButtonLink href="/economics#calculator-heading" variant="secondary" className="w-full">
                Try the model
              </ButtonLink>
              <HeroVideo placement="nav" />
            </span>
          }
        />
        <main id="main" className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/economics" element={<EconomicsPage />} />
            <Route path="/use-cases" element={<UseCasesPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route
              path="/services"
              element={<Navigate to="/how-it-works" replace />}
            />
            <Route
              path="/work/*"
              element={<Navigate to="/use-cases" replace />}
            />
            <Route path="/contact" element={<Navigate to="/faq" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
        <Footer />
      </PageTransitionProvider>
      <SmoothScroll />
      <RevealController />
    </BrowserRouter>
  );
}
