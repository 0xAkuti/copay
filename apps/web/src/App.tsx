import { lazy, Suspense, useEffect, useState } from "react";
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
import { CatalogNavLink } from "@/components/product/CatalogNavLink";
import { routeNames } from "@/content/routes";
import { site } from "@/content/site";
import { GatewayEnvironmentProvider } from "@/lib/gateway-environment";
import { revealReady } from "@/lib/motion/scroll-state";

const Presentation = lazy(() => import("@/components/presentation/Presentation"));
const CatalogPage = lazy(() => import("@/app/catalog/page"));

const descriptions: Record<string, string> = {
  "/catalog": "Browse CoPay’s live API catalog, get quotes, connect your agent and explore gateway activity.",
  "/catalog/connect": "Connect your AI agent to CoPay with prompts, MCP tools and gateway integration.",
  "/catalog/add": "Preview and register a compatible x402 endpoint in CoPay’s API catalog.",
  "/catalog/activity": "Explore CoPay’s live gateway activity, revenue, costs, savings and recent transactions.",
  "/welcome": site.description,
  "/how-it-works":
    "Follow a request through matching, pooling, acquisition, and eligible response reuse.",
  "/economics":
    "Explore CoPay’s equal-split pricing, service fees, price floor, and rebate credits.",
  "/use-cases":
    "Follow CoPay’s BTC spot-price demo, pooled risk-report test, and paid Hedera x402 reuse flow.",
  "/faq":
    "Answers about data carpooling, request matching, freshness, permissions, and costs.",
};

function DocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const path = pathname.replace(/\/+$/, "");
    const page = routeNames()[path];
    document.title =
      pathname === "/welcome"
        ? `${site.name} / Data carpooling for AI agents`
        : `${page ?? "Page not found"} / ${site.name}`;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", descriptions[path] ?? site.description);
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
    revealReady().then(() => {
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
  const [presentationOpen, setPresentationOpen] = useState(false);
  return (
    <BrowserRouter>
      <GatewayEnvironmentProvider>
      <DocumentTitle />
      <RouteAnchor />
      <a
        href="#main"
        className="type-ui sr-only z-50 bg-ink px-4 py-3 text-paper focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
      >
        Skip to content
      </a>
      <PageTransitionProvider names={routeNames()}>
        <Header
          onPresentation={() => setPresentationOpen(true)}
          bookCall={
            <div className="flex items-center gap-3">
              <CatalogNavLink />
              <HeroVideo placement="nav" />
            </div>
          }
          bookCallMenu={
            <div className="grid gap-3">
              <CatalogNavLink className="w-full" layout="mobile" />
              <HeroVideo placement="nav" />
            </div>
          }
        />
        <main id="main" className="flex-1">
          <Routes>
            <Route path="/" element={<Navigate to="/welcome" replace />} />
            <Route path="/welcome" element={<HomePage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/economics" element={<EconomicsPage />} />
            <Route path="/use-cases" element={<UseCasesPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/catalog" element={<Suspense fallback={<p className="container-page py-12" role="status">Loading the API catalog…</p>}><CatalogPage /></Suspense>} />
            <Route path="/catalog/connect" element={<Suspense fallback={<p className="container-page py-12" role="status">Loading agent setup…</p>}><CatalogPage /></Suspense>} />
            <Route path="/catalog/add" element={<Suspense fallback={<p className="container-page py-12" role="status">Loading endpoint submission…</p>}><CatalogPage /></Suspense>} />
            <Route path="/catalog/activity" element={<Suspense fallback={<p className="container-page py-12" role="status">Loading gateway activity…</p>}><CatalogPage /></Suspense>} />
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
      {presentationOpen && (
        <Suspense fallback={null}>
          <Presentation onClose={() => setPresentationOpen(false)} />
        </Suspense>
      )}
      <SmoothScroll />
      <RevealController />
      </GatewayEnvironmentProvider>
    </BrowserRouter>
  );
}
