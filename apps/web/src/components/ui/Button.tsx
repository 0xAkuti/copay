import { TransitionLink as Link } from "@/components/motion/TransitionLink";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";

type Variant = "primary" | "secondary";

type LinkProps = {
  href: string;
  variant?: Variant;
  /** Opens in a new tab and shows the external icon (scheduler hand-off). */
  external?: boolean;
  className?: string;
  children: ReactNode;
};

/** Pill link styled as a button. Labels say what happens; no arrows. */
export function ButtonLink({
  href,
  variant = "primary",
  external,
  className = "",
  children,
}: LinkProps) {
  const cls = `btn btn-${variant} type-ui ${className}`;
  if (external) {
    return (
      <a href={href} className={cls} target="_blank" rel="noopener noreferrer">
        {children}
        <Icon name="external" size={20} />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

type ButtonProps = ComponentPropsWithoutRef<"button"> & { variant?: Variant };

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`btn btn-${variant} type-ui ${className}`}
      {...props}
    />
  );
}
