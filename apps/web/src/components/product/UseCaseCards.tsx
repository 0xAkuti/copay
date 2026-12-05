import { TransitionLink } from "@/components/motion/TransitionLink";
import { Icon } from "@/components/icons/Icon";
import { useCases } from "@/content/use-cases";
import { UseCaseArt } from "./UseCaseArt";

export function UseCaseCards() {
  return (
    <ul className="mt-(--stack-heading) grid gap-x-6 gap-y-14 sm:grid-cols-2 md:grid-cols-3">
      {useCases.map((item, i) => (
        <li key={item.id} className={i === 1 ? "md:mt-24" : i === 2 ? "md:mt-48" : ""}>
          <TransitionLink href={`/use-cases#${item.id}`} className="case-card group block">
            <UseCaseArt kind={item.visual} />
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-4">
              <span className="type-small">{item.category}</span>
              <span className="type-small text-ink-muted">{item.mode}</span>
            </div>
            <h3 className="type-heading mt-6">{item.name}</h3>
            <p className="type-body mt-4 text-ink-muted">{item.outcome}</p>
            <span className="case-card-action type-ui mt-6 flex items-center gap-3 border-y border-line px-4 py-4">
              <Icon name="arrow-right" size={20} className="shrink-0" />
              <span>Explore this usecase</span>
            </span>
          </TransitionLink>
        </li>
      ))}
    </ul>
  );
}
