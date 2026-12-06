import { TransitionLink as Link } from "@/components/motion/TransitionLink";
import { Logo } from "@/components/brand/Logo";
import { Container } from "@/components/ui/Container";
import { nav, site } from "@/content/site";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { GATEWAY_ENS, ensProfileUrl, environmentLabel, environmentPath } from "@/lib/gateway-config";

const catalogLinks = [
  { href: "/catalog", label: "Browse APIs" },
  { href: "/catalog/connect", label: "Use with AI" },
  { href: "/catalog/activity", label: "Activity" },
  { href: "/catalog/add", label: "Add your x402" },
] as const;

export function Footer() {
  const { environment, gateway } = useGatewayEnvironment();
  return (
    <footer data-inverted className="bg-ink text-paper">
      <Container>
        <div aria-hidden="true" className="h-px bg-ink-faint" />
      </Container>
      <Container className="grid-page gap-y-12 pt-16 pb-10 md:pt-24">
        <nav aria-label="Footer" className="col-span-2">
          <h2 className="type-small mb-4 text-ink-faint">Explore</h2>
          <ul className="type-ui grid gap-3">
            <li>
              <Link href="/welcome" className="link-draw">
                Home
              </Link>
            </li>
            <li><a href={`${gateway}/`} className="link-draw" title={`${environmentLabel(environment)} agent gateway`}>For Agents</a></li>
            {nav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="link-draw">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Catalog" className="col-span-2">
          <h2 className="type-small mb-4 text-ink-faint">Catalog</h2>
          <ul className="type-ui grid gap-3">
            {catalogLinks.map((item) => (
              <li key={item.href}>
                <Link href={environmentPath(item.href, environment)} className="link-draw">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="col-span-2 md:col-span-4">
          <h2 className="type-small mb-4 text-ink-faint">Data carpooling</h2>
          <p className="type-body max-w-[26ch]">
            Buy data together.
            <br />
            Let others join later.
            <br />
            Get credits back.
          </p>
        </div>
        <div className="col-span-full sm:col-span-2 md:col-span-4 md:col-start-9">
          <h2 className="type-small mb-4 text-ink-faint">
            Built for agent payments
          </h2>
          <p className="type-body">
            An x402 gateway for shared API purchases. Agents set their limits;
            CoPay coordinates purchases, reuse, and rebate credits.
          </p>
          <p className="type-ui mt-4"><a href={ensProfileUrl(GATEWAY_ENS[environment])} className="link-draw">{GATEWAY_ENS[environment]}</a></p>
          <p className="type-small mt-2 text-ink-faint">{environmentLabel(environment)} gateway / ENS on Ethereum mainnet</p>
        </div>
        <p
          className="type-display-xl col-span-full mt-8 flex justify-center border-t border-paper pt-8 md:mt-16"
          aria-hidden="true"
        >
          <Logo name={site.name} />
        </p>
        <p className="type-small col-span-full flex flex-col justify-between gap-2 text-ink-faint sm:flex-row">
          <span>ETHGlobal 2026 / Agentic Markets</span>
          <span>
            © {new Date().getFullYear()} {site.name}
          </span>
        </p>
      </Container>
    </footer>
  );
}
