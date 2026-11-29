/**
 * E2E entry: mounts the real Rule Builder pages behind a tiny hash router.
 *   #/rule-builder              -> rule list
 *   #/rule-builder/<id|new>     -> rule editor
 *   #/rule-builder/blocks/<key> -> custom block builder
 */
import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import RuleList from "@karrio/core/modules/RuleBuilder/index";
import { RuleEditor } from "@karrio/core/components/rule-builder/rule-editor";
import { BlockEditor } from "@karrio/core/components/rule-builder/block-editor";

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function useHash() {
  const [hash, setHash] = React.useState(() => location.hash.slice(1) || "/rule-builder");
  React.useEffect(() => {
    const on = () => setHash(location.hash.slice(1) || "/rule-builder");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function Routes() {
  const parts = useHash().split("/").filter(Boolean);
  if (parts[1] === "blocks" && parts[2]) return <BlockEditor key={parts[2]} blockKey={parts[2]} />;
  if (parts[1]) return <RuleEditor key={parts[1]} ruleId={parts[1]} />;
  return <RuleList />;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <div style={{ height: "100vh" }}><Routes /></div>
  </QueryClientProvider>,
);
