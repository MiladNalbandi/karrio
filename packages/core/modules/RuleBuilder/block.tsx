"use client";
import { BlockEditor } from "@karrio/core/components/rule-builder/block-editor";
import React from "react";

/** Custom block builder page (mockup screen 2). The `key` param is "new" to create a block. */
export default function Page({ params }: { params: Promise<{ key: string }> }) {
  const [key, setKey] = React.useState<string>();

  React.useEffect(() => {
    params.then((query) => setKey(query.key));
  }, [params]);

  if (!key) return <></>;
  return <BlockEditor blockKey={key} />;
}
