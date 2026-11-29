"use client";
import { useRuleMutation, useRules, type RuleRecord } from "@karrio/hooks/rule-builder";
import { Card, CardContent } from "@karrio/ui/components/ui/card";
import { AppLink } from "@karrio/ui/core/components/app-link";
import { Button } from "@karrio/ui/components/ui/button";
import { Switch } from "@karrio/ui/components/ui/switch";
import { Badge } from "@karrio/ui/components/ui/badge";
import { toast } from "@karrio/ui/hooks/use-toast";
import { GitBranch, Plus, Trash2 } from "lucide-react";
import moment from "moment";
import React from "react";

export default function Page() {
  const { query, rules } = useRules();
  const { updateRule, deleteRule } = useRuleMutation();
  const sorted = React.useMemo(() => [...rules].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name)), [rules]);

  const toggle = async (rule: RuleRecord, is_active: boolean) => {
    try {
      await updateRule.mutateAsync({ id: rule.id, is_active, message: is_active ? "Activated" : "Deactivated" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Could not update rule", description: error?.message });
    }
  };
  const remove = async (rule: RuleRecord) => {
    if (!window.confirm(`Delete rule "${rule.name}"? This cannot be undone.`)) return;
    try {
      await deleteRule.mutateAsync(rule.id);
      toast({ title: "Rule deleted" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Could not delete rule", description: error?.message });
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6" data-testid="rb-list">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            Rule Builder <Badge variant="secondary">NEW</Badge>
          </h1>
          <p className="text-sm text-gray-500">Build carrier-selection rules visually with conditions, logic gates and actions.</p>
        </div>
        <Button asChild>
          <AppLink href="/rule-builder/new">
            <Plus className="mr-1 h-4 w-4" /> New rule
          </AppLink>
        </Button>
      </div>

      {query.isLoading && <p className="text-sm text-gray-500">Loading rules…</p>}
      {query.isError && <p className="text-sm text-red-600">Could not load rules: {(query.error as Error)?.message}</p>}

      {!query.isLoading && !query.isError && sorted.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <GitBranch className="h-8 w-8 text-indigo-500" />
            <p className="font-medium">No rules yet</p>
            <p className="max-w-sm text-sm text-gray-500">Drag conditions onto a canvas and connect YES / NO paths to the carrier you want to use.</p>
            <Button asChild size="sm">
              <AppLink href="/rule-builder/new">Create your first rule</AppLink>
            </Button>
          </CardContent>
        </Card>
      )}

      {sorted.length > 0 && (
        <Card>
          <CardContent className="divide-y p-0">
            {sorted.map((rule) => (
              <div key={rule.id} className="flex items-center gap-4 px-4 py-3" data-testid="rb-rule-row">
                <Badge variant="outline">P{rule.priority}</Badge>
                <div className="min-w-0 flex-1">
                  <AppLink href={`/rule-builder/${rule.id}`} className="font-medium text-indigo-700 hover:underline">
                    {rule.name}
                  </AppLink>
                  <div className="text-xs text-gray-500">
                    v{rule.version} · updated {moment(rule.updated_at).fromNow()}
                  </div>
                </div>
                <Switch aria-label={`Active ${rule.name}`} checked={rule.is_active} onCheckedChange={(v) => toggle(rule, v)} />
                <Button variant="ghost" size="icon" aria-label={`Delete ${rule.name}`} onClick={() => remove(rule)}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
