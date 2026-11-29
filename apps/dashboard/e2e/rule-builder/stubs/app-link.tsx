import React from "react";
export const AppLink = React.forwardRef<HTMLAnchorElement, any>(({ href, children, ...p }, ref) => (
  <a ref={ref} href={`#${href}`} data-href={href} {...p}>{children}</a>
));
