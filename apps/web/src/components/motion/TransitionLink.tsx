"use client";

// Anchor with the page transition. Without JavaScript it is a plain link.
// Modified clicks, new tabs, other sites, mailto/tel, in-page hashes and links
// to the current page are left to the browser. Reduced motion navigates at once.
import type { ComponentProps, MouseEvent } from "react";
import { useNavigate } from "react-router";
import { useTransitionNavigate } from "./PageTransition";

export function TransitionLink({
    onClick,
    href,
    ...props
}: ComponentProps<"a">) {
    const transition = useTransitionNavigate();
    const navigate = useNavigate();

    const handle = (e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.currentTarget;
        if (a.target && a.target !== "_self") return;
        const url = new URL(a.href, location.href);
        if (url.origin !== location.origin) return;
        if (url.pathname === location.pathname && url.search === location.search) {
            if (url.hash) return;
            e.preventDefault();
            return;
        }
        const to = url.pathname + url.search + url.hash;
        e.preventDefault();
        if (!transition(to)) navigate(to);
    };

    return <a href={href} {...props} onClick={handle} />;
}
