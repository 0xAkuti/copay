import artSvg from "@/assets/hero/server-aisle.svg?raw";
import { hero } from "@/content/home";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { Rule } from "@/components/ui/Section";
import { HeroArt } from "./HeroArt";
import { HeroHeadline } from "./HeroHeadline";
import { HeroVideo } from "./HeroVideo";

// The illustration's path data, read from the generated SVG
// (bun run generate:hero rewrites it).
const ART_PATH = artSvg.match(/\sd="([^"]+)"/)?.[1] ?? "";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="hero-fill flex flex-col pb-(--section-standard) md:pb-8"
    >
      {/* From 900px header and hero fill one screen: the art takes the height left over
          (between 240px and the container width / 2.6). Any space it cannot take goes above
          the headline (HeroHeadline adds it in spacing steps). */}
      <Container className="@container flex flex-1 flex-col">
        <Rule />
        <div className="grid-page gap-y-8 pt-6 md:mt-auto md:items-end md:pt-[calc(2rem+var(--hero-extra,0px))]">
          <HeroHeadline id="hero-heading" lines={hero.lines} />
          {/* The buttons' bottom edge sits on the headline's last baseline. */}
          <div className="col-span-full grid gap-6 md:col-span-5 md:col-start-8 md:mb-(--hero-baseline,0px)">
            <p className="type-lead measure-body">{hero.lead}</p>
            <div className="hero-actions">
              <ButtonLink href={hero.primary.href}>
                {hero.primary.label}
              </ButtonLink>
              <ButtonLink href={hero.secondary.href} variant="secondary">
                {hero.secondary.label}
              </ButtonLink>
            </div>
          </div>
        </div>
        <HeroArt
          d={ART_PATH}
          className="mt-12 md:mt-(--stack-heading) md:min-h-60 md:max-h-[calc(100cqw/2.6)] md:flex-1"
        >
          <HeroVideo />
        </HeroArt>
      </Container>
    </section>
  );
}
