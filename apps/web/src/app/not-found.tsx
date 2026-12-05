import { TransitionLink } from "@/components/motion/TransitionLink";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";

export default function NotFoundPage() {
    return (
        <Section aria-labelledby="page-heading" className="pt-6 md:pt-10">
            <div className="grid-page gap-y-8">
                <Heading
                    as="h1"
                    id="page-heading"
                    size="display-l"
                    className="col-span-full"
                >
                    Page not found
                </Heading>
                <p className="type-body col-span-full">
                    <TransitionLink href="/" className="link-text">
                        Back home
                    </TransitionLink>
                </p>
            </div>
        </Section>
    );
}
