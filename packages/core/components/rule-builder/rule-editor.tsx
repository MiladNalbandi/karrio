"use client";
import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type IsValidConnection,
} from "@xyflow/react";
import {
  evaluate,
  formatRule,
  graphToRule,
  parseRuleText,
  ruleChecks,
  nextNodeId,
  ruleToGraph,
  tracedEdges,
  validateRule,
  type CustomBlock,
  type EvaluationResult,
  type GraphIssue,
  type Issue,
  type Rule,
  type RuleMeta,
} from "@karrio/rule-engine";
import { useCustomBlocks, useRule, useRuleMutation, useRuleVersions, type RuleRecord, type RuleVersionRecord } from "@karrio/hooks/rule-builder";
import { useCarrierConnections } from "@karrio/hooks/user-connection";
import { AppLink } from "@karrio/ui/core/components/app-link";
import { Button } from "@karrio/ui/components/ui/button";
import { Switch } from "@karrio/ui/components/ui/switch";
import { Input } from "@karrio/ui/components/ui/input";
import { toast } from "@karrio/ui/hooks/use-toast";
import { Code2, Play, Save, Undo2, Upload, Workflow } from "lucide-react";
import { useRouter } from "next/navigation";
import { DEFAULT_TEST_INPUTS, toContext, type TestInputs } from "./test-context";
import { TestPanel } from "./test-panel";
import { describeAction, describeGate, describeTest, DRAG_MIME, type BlockTemplate } from "./catalog";
import { canConnect, fromRF, makeEdge, toRFEdges, toRFNodes } from "./adapter";
import type { RuleRFEdge, RuleRFNode } from "./types";
import { SettingsPanel } from "./settings-panel";
import { CodeView } from "./code-view";
import { NODE_TYPES } from "./nodes";
import { PathLegend, ZoomLevel } from "./canvas-legend";
import { Palette } from "./palette";
import React from "react";

const HISTORY_LIMIT = 50;

/** A small starter rule for new documents (mockup screen 1, simplified). */
export function starterRule(id: string): Rule {
  return {
    $schema: "karrio.rule/v1",
    id,
    name: "New rule",
    priority: 1,
    is_active: true,
    units: { weight: "kg", dimension: "cm" },
    root: {
      type: "condition",
      id: "condition_1",
      test: { field: "parcel.weight", op: "gt", value: 5, unit: "kg" },
      yes: { type: "action", id: "action_1", do: "use_service", carrier: "dhl_express" },
      no: { type: "action", id: "action_2", do: "select", strategy: "cheapest" },
    },
  };
}

/** Find a node (or nested gate input) by id in a rule tree. */
function findNode(node: unknown, id: string): unknown {
  if (!node || typeof node !== "object") return undefined;
  const n = node as Record<string, unknown>;
  if (n.id === id) return n;
  for (const child of [n.yes, n.no, ...(Array.isArray(n.inputs) ? n.inputs : [])]) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return undefined;
}

function newRuleId(): string {
  return `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function nodeLabel(n: RuleRFNode | undefined, passed: boolean): string {
  if (!n) return "";
  const verdict = passed ? "YES" : "NO";
  switch (n.type) {
    case "condition":
      return `${describeTest(n.data.test)} → ${verdict}`;
    case "gate":
      return `${describeGate(n.data)} → ${verdict}`;
    case "custom":
      return `${n.data.title ?? n.data.ref} → ${verdict}`;
    case "action":
      return describeAction(n.data).label;
    default:
      return n.id;
  }
}

export function RuleEditor({ ruleId }: { ruleId: string }) {
  const isNew = ruleId === "new";
  const { query, rule: record } = useRule(isNew ? undefined : ruleId);

  if (!isNew && query.isLoading) return <div className="p-6 text-sm text-gray-500">Loading rule…</div>;
  if (!isNew && (query.isError || !record)) {
    return (
      <div className="p-6 text-sm">
        <p className="text-red-600">Could not load this rule.</p>
        <AppLink href="/rule-builder" className="text-indigo-600 hover:underline">Back to rules</AppLink>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <EditorCanvas key={record?.id ?? "new"} record={record} />
    </ReactFlowProvider>
  );
}

function EditorCanvas({ record }: { record?: RuleRecord }) {
  const router = useRouter();
  const flow = useReactFlow<RuleRFNode, RuleRFEdge>();
  const { blocks } = useCustomBlocks();
  const { user_connections } = useCarrierConnections();
  const { createRule, updateRule } = useRuleMutation();

  const initial = React.useMemo(() => record?.rule ?? starterRule(newRuleId()), [record]);
  const initialGraph = React.useMemo(() => ruleToGraph(initial), [initial]);
  const [meta, setMeta] = React.useState<RuleMeta>(() => ({
    id: initial.id,
    name: initial.name,
    priority: initial.priority ?? 1,
    is_active: initial.is_active ?? true,
    units: initial.units,
  }));
  const [nodes, setNodes, onNodesChange] = useNodesState<RuleRFNode>(toRFNodes(initialGraph));
  const [edges, setEdges, onEdgesChange] = useEdgesState<RuleRFEdge>(toRFEdges(initialGraph));
  const [selectedId, setSelectedId] = React.useState<string>();
  const [issues, setIssues] = React.useState<{ errors: (GraphIssue | Issue)[]; warnings: (GraphIssue | Issue)[] }>({ errors: [], warnings: [] });
  const [testInputs, setTestInputs] = React.useState<TestInputs>(DEFAULT_TEST_INPUTS);
  const [result, setResult] = React.useState<EvaluationResult>();
  const [testError, setTestError] = React.useState<string>();
  const history = React.useRef<{ nodes: RuleRFNode[]; edges: RuleRFEdge[] }[]>([]);
  const [view, setView] = React.useState<"visual" | "code">("visual");
  const [codeText, setCodeText] = React.useState("");
  const { versions } = useRuleVersions(record?.id);
  const importInput = React.useRef<HTMLInputElement>(null);

  const blockMap = React.useMemo<Record<string, CustomBlock>>(() => Object.fromEntries(blocks.map((b) => [b.key, b.block])), [blocks]);
  const carriers = React.useMemo(
    () => Array.from(new Set(user_connections.flatMap((c: any) => [c.carrier_name, c.carrier_id]).filter(Boolean))) as string[],
    [user_connections],
  );
  const blockNames = React.useMemo(() => Object.fromEntries(blocks.map((b) => [b.key, b.name])), [blocks]);
  const validateOpts = React.useMemo(() => ({ blocks: blockMap, connectedCarriers: carriers.length ? carriers : undefined }), [blockMap, carriers]);
  const parsed = React.useMemo(() => parseRuleText(codeText, validateOpts), [codeText, validateOpts]);
  const checks = React.useMemo(() => ruleChecks(parsed, validateOpts), [parsed, validateOpts]);

  /** Snapshot the graph before a structural change so it can be undone. */
  const remember = React.useCallback(() => {
    history.current = [...history.current.slice(-HISTORY_LIMIT + 1), { nodes: flow.getNodes(), edges: flow.getEdges() }];
  }, [flow]);

  const clearTrace = React.useCallback(() => setResult(undefined), []);

  const undo = () => {
    const last = history.current.pop();
    if (!last) return;
    setNodes(last.nodes);
    setEdges(last.edges);
    clearTrace();
  };

  const addBlock = React.useCallback(
    (template: BlockTemplate, position?: { x: number; y: number }) => {
      remember();
      const current = flow.getNodes();
      const id = nextNodeId(template.kind, current.map((n) => n.id));
      const fallback = { x: 300, y: Math.max(0, ...current.map((n) => n.position.y)) + 130 };
      const node = { id, type: template.kind, position: position ?? fallback, data: structuredClone(template.data), selected: true } as RuleRFNode;
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), node] as RuleRFNode[]);
      setSelectedId(id);
      clearTrace();
    },
    [flow, remember, setNodes, clearTrace],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_MIME);
    if (!raw) return;
    try {
      addBlock(JSON.parse(raw) as BlockTemplate, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    } catch {
      /* ignore foreign drag payloads */
    }
  };

  const isValidConnection: IsValidConnection<RuleRFEdge> = (c) => canConnect(flow.getNodes(), flow.getEdges(), c);
  const onConnect = (c: Connection) => {
    if (!canConnect(nodes, edges, c)) return;
    remember();
    const edge = makeEdge(c.source, (c.sourceHandle ?? "out") as never, c.target, (c.targetHandle ?? "in") as never);
    setEdges((es) => addEdge(edge, es));
    clearTrace();
  };

  const updateData = (id: string, data: Record<string, unknown>) => {
    remember();
    setNodes((ns) => ns.map((n) => (n.id === id ? ({ ...n, data } as RuleRFNode) : n)));
    clearTrace();
  };

  const deleteNode = (id: string) => {
    remember();
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelectedId(undefined);
    clearTrace();
  };

  /** Replace canvas and settings with a rule document (Code view edits, version restore, import). */
  const loadRule = React.useCallback(
    (rule: Rule) => {
      const graph = ruleToGraph(rule);
      setMeta({ id: rule.id, name: rule.name, priority: rule.priority ?? 1, is_active: rule.is_active ?? true, units: rule.units });
      setNodes(toRFNodes(graph));
      setEdges(toRFEdges(graph));
      setSelectedId(undefined);
      clearTrace();
    },
    [setNodes, setEdges, clearTrace],
  );

  const onCodeText = (text: string) => {
    setCodeText(text);
    const next = parseRuleText(text, validateOpts);
    if (next.ok) {
      remember();
      loadRule(next.rule);
    }
  };

  const showCode = () => {
    if (view === "code") return;
    const built = graphToRule(fromRF(flow.getNodes(), flow.getEdges()), meta);
    if (!built.rule) {
      setIssues({ errors: built.errors, warnings: built.warnings });
      toast({ variant: "destructive", title: "Cannot show code", description: "Fix the canvas problems first." });
      return;
    }
    setCodeText(formatRule(built.rule));
    setView("code");
  };

  const showVisual = () => {
    if (view === "visual") return;
    if (!parsed.ok) {
      toast({ variant: "destructive", title: "JSON has errors", description: "Fix the checks before going back to the canvas." });
      return;
    }
    setView("visual");
    window.setTimeout(() => flow.fitView(), 0);
  };

  const restoreVersion = (v: RuleVersionRecord) => {
    const text = formatRule(v.rule);
    onCodeText(text);
    toast({ title: `Loaded v${v.version}`, description: "Save the rule to keep this version." });
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    if (view !== "code") setView("code");
    onCodeText(text);
  };

  /** Build the rule document from the canvas and run local checks. */
  const compile = (): Rule | null => {
    if (view === "code") {
      setIssues({ errors: parsed.errors, warnings: parsed.warnings });
      return parsed.ok ? parsed.rule : null;
    }
    const built = graphToRule(fromRF(flow.getNodes(), flow.getEdges()), meta);
    if (!built.rule) {
      setIssues({ errors: built.errors, warnings: built.warnings });
      return null;
    }
    const checks = validateRule(built.rule, { blocks: blockMap, connectedCarriers: carriers.length ? carriers : undefined });
    setIssues({ errors: checks.errors, warnings: [...built.warnings, ...checks.warnings] });
    return checks.errors.length ? null : built.rule;
  };

  const runTest = () => {
    const rule = compile();
    if (!rule) {
      setResult(undefined);
      setTestError("Fix the problems below before testing.");
      return;
    }
    setTestError(undefined);
    try {
      setResult(evaluate({ ...rule, is_active: true }, toContext(testInputs), { blocks: blockMap }));
    } catch (error) {
      setResult(undefined);
      setTestError((error as Error).message);
    }
  };

  const save = async () => {
    const rule = compile();
    if (!rule) {
      toast({ variant: "destructive", title: "Rule not saved", description: "Fix the problems listed under the canvas." });
      return;
    }
    try {
      if (record) {
        await updateRule.mutateAsync({ id: record.id, rule, message: "Edited in the visual builder" });
        toast({ title: "Rule saved" });
      } else {
        const created = await createRule.mutateAsync({ rule, message: "Created in the visual builder" });
        toast({ title: "Rule created" });
        router.push(`./${created.id}`);
      }
    } catch (error: any) {
      setIssues({ errors: error?.errors?.length ? error.errors : [{ path: "$", message: error?.message ?? "Save failed" }], warnings: error?.warnings ?? [] });
      toast({ variant: "destructive", title: "Rule not saved", description: error?.message });
    }
  };

  // Decorate nodes / edges with trace highlight, error flags and custom block names.
  const traced = React.useMemo(() => new Map(result?.trace.map((t) => [t.node, t.passed]) ?? []), [result]);
  const errorNodes = React.useMemo(() => new Set(issues.errors.map((e) => ("node" in e ? e.node : undefined)).filter(Boolean)), [issues]);
  const viewNodes = React.useMemo(
    () =>
      nodes.map((n) => {
        const passed = n.type === "start" ? (result ? true : undefined) : traced.get(n.id);
        const title = n.type === "custom" ? blockNames[n.data.ref] : undefined;
        return { ...n, data: { ...n.data, traced: passed, hasError: errorNodes.has(n.id), ...(title ? { title } : {}) } } as RuleRFNode;
      }),
    [nodes, traced, result, errorNodes, blockNames],
  );
  const viewEdges = React.useMemo(() => {
    if (!result) return edges;
    const lit = tracedEdges(fromRF(nodes, edges), result.trace);
    return edges.map((e) => (lit.has(e.id) ? { ...e, animated: true, style: { ...e.style, strokeWidth: 3 } } : { ...e, style: { ...e.style, opacity: 0.35 } }));
  }, [edges, nodes, result]);

  const selected = nodes.find((n) => n.id === selectedId);
  const inputEdges = edges.filter((e) => e.target === selectedId && e.targetHandle === "inputs");
  const inputCount = inputEdges.length;
  const gateInfo = React.useMemo(() => {
    if (selected?.type !== "gate") return { labels: [] as string[], code: undefined };
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const sources = inputEdges.map((e) => byId.get(e.source)).filter((n): n is RuleRFNode => !!n);
    sources.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const labels = sources.map((n) => nodeLabel(n, true).replace(/ → YES$/, ""));
    const built = graphToRule(fromRF(nodes, edges), meta);
    const found = built.rule ? findNode(built.rule.root, selected.id) : undefined;
    return { labels, code: found ? JSON.stringify(found, null, 2) : undefined };
  }, [selected, nodes, edges, meta, inputEdges]);
  const pathLabels = (result?.trace ?? [])
    .map((t) => ({ t, n: nodes.find((n) => n.id === t.node) }))
    .filter(({ n }) => n)
    .map(({ t, n }) => nodeLabel(n, t.passed));
  const saving = createRule.isLoading || updateRule.isLoading;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col" data-testid="rb-editor">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-2">
        <div className="min-w-0">
          <div className="text-xs text-gray-500">
            <AppLink href="/rule-builder" className="hover:underline">Rule Builder</AppLink> / Rules
          </div>
          <Input aria-label="Rule name" disabled={view === "code"} className="h-8 w-64 font-semibold" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch aria-label="Active" disabled={view === "code"} checked={meta.is_active ?? true} onCheckedChange={(v) => setMeta({ ...meta, is_active: v })} /> Active
        </label>
        <label className="flex items-center gap-2 text-sm">
          Priority
          <Input aria-label="Priority" disabled={view === "code"} type="number" min={1} className="h-8 w-16" value={meta.priority ?? 1} onChange={(e) => setMeta({ ...meta, priority: Math.max(1, Number(e.target.value) || 1) })} />
        </label>
        <div className="inline-flex rounded-md border p-0.5 text-sm" role="tablist" aria-label="Editor view">
          <button role="tab" aria-selected={view === "visual"} data-testid="rb-view-visual" onClick={showVisual} className={`flex items-center gap-1 rounded px-2 py-1 ${view === "visual" ? "bg-indigo-600 text-white" : "text-gray-600"}`}>
            <Workflow className="h-4 w-4" /> Visual
          </button>
          <button role="tab" aria-selected={view === "code"} data-testid="rb-view-code" onClick={showCode} className={`flex items-center gap-1 rounded px-2 py-1 ${view === "code" ? "bg-indigo-600 text-white" : "text-gray-600"}`}>
            <Code2 className="h-4 w-4" /> Code
          </button>
        </div>
        {view === "code" && <span className="text-xs text-gray-500">Edits here update the canvas live</span>}
        <div className="ml-auto flex items-center gap-2">
          {record && <span className="text-xs text-gray-500">v{record.version} · schema karrio.rule/v1</span>}
          <input ref={importInput} type="file" accept="application/json,.json" className="hidden" data-testid="rb-import-file" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ""; }} />
          <Button variant="outline" size="sm" onClick={() => importInput.current?.click()}>
            <Upload className="mr-1 h-4 w-4" /> Import JSON
          </Button>
          <Button variant="outline" size="sm" onClick={undo} disabled={view === "code" || history.current.length === 0} title="Undo">
            <Undo2 className="mr-1 h-4 w-4" /> Undo
          </Button>
          <Button variant="outline" size="sm" onClick={runTest} disabled={view === "code"} data-testid="rb-run-test">
            <Play className="mr-1 h-4 w-4" /> Run test
          </Button>
          <Button size="sm" onClick={save} disabled={saving} data-testid="rb-save">
            <Save className="mr-1 h-4 w-4" /> {saving ? "Saving…" : "Save rule"}
          </Button>
        </div>
      </header>
      {view === "code" ? (
        <CodeView text={codeText} onText={onCodeText} parsed={parsed} checks={checks} ruleId={record?.id} versions={versions} onRestore={restoreVersion} />
      ) : (
      <div className="flex min-h-0 flex-1">
        <Palette blocks={blocks} onAdd={(t) => addBlock(t)} />
        <main className="relative flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop} data-testid="rb-canvas">
            <ReactFlow<RuleRFNode, RuleRFEdge>
              nodes={viewNodes}
              edges={viewEdges}
              nodeTypes={NODE_TYPES}
              onNodesChange={(changes) => {
                if (changes.some((c) => c.type === "remove")) remember();
                onNodesChange(changes);
              }}
              onEdgesChange={(changes) => {
                if (changes.some((c) => c.type === "remove")) { remember(); clearTrace(); }
                onEdgesChange(changes);
              }}
              onNodeDragStart={remember}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              onSelectionChange={({ nodes: sel }) => setSelectedId(sel[0]?.id)}
              deleteKeyCode={["Backspace", "Delete"]}
              fitView
              minZoom={0.2}
              maxZoom={2}
            >
              <Background gap={16} />
              <Controls showInteractive={false} />
              <ZoomLevel />
              <PathLegend />
            </ReactFlow>
          </div>
          {(issues.errors.length > 0 || issues.warnings.length > 0) && (
            <div className="max-h-40 overflow-y-auto border-t bg-white px-4 py-2 text-xs" data-testid="rb-issues">
              {issues.errors.map((e, i) => (
                <div key={`e${i}`} className="text-red-600">✕ {"node" in e && e.node ? `[${e.node}] ` : "path" in e ? `${e.path}: ` : ""}{e.message}</div>
              ))}
              {issues.warnings.map((w, i) => (
                <div key={`w${i}`} className="text-amber-600">! {"node" in w && w.node ? `[${w.node}] ` : "path" in w ? `${w.path}: ` : ""}{w.message}</div>
              ))}
            </div>
          )}
        </main>
        <aside className="w-72 shrink-0 space-y-6 overflow-y-auto border-l bg-white p-4">
          <SettingsPanel node={selected} inputCount={inputCount} inputLabels={gateInfo.labels} code={gateInfo.code} blocks={blocks} carriers={carriers} onChange={updateData} onDelete={deleteNode} />
          <TestPanel inputs={testInputs} onInputs={setTestInputs} onRun={runTest} result={result} pathLabels={pathLabels} error={testError} />
        </aside>
      </div>
      )}
    </div>
  );
}
