/** Hash router stand-in for next/navigation. Relative pushes resolve like the browser would. */
export function resolveHref(href: string): string {
  if (href.startsWith("/")) return href;
  const base = location.hash.slice(1) || "/rule-builder";
  return new URL(href, `http://x${base}`).pathname;
}
export function useRouter() {
  return { push: (u: string) => { (window as any).__rbPushed = u; location.hash = resolveHref(u); } };
}
