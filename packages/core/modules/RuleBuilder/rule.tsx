"use client";
import { RuleEditor } from "@karrio/core/components/rule-builder/rule-editor";
import React from "react";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const [id, setId] = React.useState<string>();

  React.useEffect(() => {
    params.then((query) => setId(query.id));
  }, [params]);

  if (!id) return <></>;
  return <RuleEditor ruleId={id} />;
}
