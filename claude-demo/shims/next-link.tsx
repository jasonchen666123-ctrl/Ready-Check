import { forwardRef, type AnchorHTMLAttributes } from "react";
import { useRouterCtx } from "../runtime/router";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string | { pathname: string }; prefetch?: boolean; replace?: boolean; scroll?: boolean };
const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, prefetch: _p, replace, scroll: _s, onClick, ...rest }, ref) {
  const r = useRouterCtx();
  const to = typeof href === "string" ? href : href.pathname;
  const external = /^[a-z]+:/i.test(to);
  return (
    <a ref={ref} href={external ? to : `#${to}`} {...rest} onClick={(e) => {
      onClick?.(e);
      if (external || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      (replace ? r.replace : r.push)(to);
    }} />
  );
});
export default Link;
