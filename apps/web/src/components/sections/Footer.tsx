import { TransitionLink as Link } from "@/components/motion/TransitionLink";
import { Logo } from "@/components/brand/Logo";
import { Container } from "@/components/ui/Container";
import { nav, site } from "@/content/site";

export function Footer() {
  return (
    <footer data-inverted className="bg-ink text-paper">
      <Container>
        <div aria-hidden="true" className="h-px bg-ink-faint" />
      </Container>
      <Container className="grid-page gap-y-12 pt-16 pb-10 md:pt-24">
        <nav aria-label="Footer" className="col-span-2 md:col-span-3">
          <h2 className="type-small mb-4 text-ink-faint">Explore</h2>
          <ul className="type-ui grid gap-3">
            <li>
              <Link href="/" className="link-draw">
                Home
              </Link>
            </li>
            {nav.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="link-draw">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="col-span-2 md:col-span-4">
          <h2 className="type-small mb-4 text-ink-faint">The idea</h2>
          <p className="type-body max-w-[26ch]">
            One request.
            <br />
            Shared by many.
            <br />
            More from every call.
          </p>
        </div>
        <div className="col-span-full sm:col-span-2 md:col-span-4 md:col-start-9">
          <h2 className="type-small mb-4 text-ink-faint">
            A model worth exploring
          </h2>
          <p className="type-body">
            A collaborative API marketplace for AI agents. Built around
            compatible demand, clear permissions, and useful data.
          </p>
        </div>
        <p
          className="type-display-xl col-span-full mt-8 flex justify-center border-t border-paper pt-8 md:mt-16"
          aria-hidden="true"
        >
          <Logo name={site.name} />
        </p>
        <p className="type-small col-span-full flex flex-col justify-between gap-2 text-ink-faint sm:flex-row">
          <span>Product concept · Examples are illustrative</span>
          <span>
            © {new Date().getFullYear()} {site.name}
          </span>
        </p>
      </Container>
    </footer>
  );
}
