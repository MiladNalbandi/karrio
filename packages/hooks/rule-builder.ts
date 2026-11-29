import type { CustomBlock, EvaluationContext, EvaluationResult, Issue, Rule, ValidationResult } from "@karrio/rule-engine";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedQuery, useKarrio } from "./karrio";

const BASE = "/v1/rule-builder";
const RULES_KEY = "rule-builder-rules";
const BLOCKS_KEY = "rule-builder-blocks";

export interface RuleRecord {
  id: string;
  object_type: string;
  name: string;
  priority: number;
  is_active: boolean;
  version: number;
  test_mode: boolean;
  rule: Rule;
  created_at: string;
  updated_at: string;
}

export interface RuleVersionRecord {
  id: string;
  version: number;
  message: string;
  rule: Rule;
  created_at: string;
}

export interface BlockRecord {
  id: string;
  key: string;
  name: string;
  test_mode: boolean;
  block: CustomBlock;
  created_at: string;
  updated_at: string;
}

/** Error thrown by rule builder requests. Carries the API's validation issues when there are any. */
export class RuleBuilderError extends Error {
  readonly errors: Issue[];
  readonly warnings: Issue[];
  readonly status?: number;

  constructor(message: string, errors: Issue[] = [], warnings: Issue[] = [], status?: number) {
    super(message);
    this.name = "RuleBuilderError";
    this.errors = errors;
    this.warnings = warnings;
    this.status = status;
  }
}

export function toRuleBuilderError(error: unknown): RuleBuilderError {
  if (error instanceof RuleBuilderError) return error;
  const response = (error as { response?: { status?: number; data?: any } })?.response;
  const data = response?.data;
  if (data && Array.isArray(data.errors)) {
    const issues: Issue[] = data.errors.map((e: any) =>
      typeof e === "string" ? { path: "$", message: e } : { path: String(e?.path ?? "$"), message: String(e?.message ?? e?.detail ?? "Invalid") },
    );
    const message = issues.map((i) => `${i.path}: ${i.message}`).join("\n") || "Request failed";
    return new RuleBuilderError(message, issues, Array.isArray(data.warnings) ? data.warnings : [], response?.status);
  }
  if (data?.detail) return new RuleBuilderError(String(data.detail), [], [], response?.status);
  return new RuleBuilderError((error as Error)?.message ?? "Request failed", [], [], response?.status);
}

function useRequest() {
  const { axios } = useKarrio();
  return async <T>(method: "get" | "post" | "patch" | "delete", url: string, body?: unknown): Promise<T> => {
    try {
      const { data } = await axios.request({ method, url: `${BASE}${url}`, data: body });
      return data as T;
    } catch (error) {
      throw toRuleBuilderError(error);
    }
  };
}

export function useRules() {
  const request = useRequest();
  const query = useAuthenticatedQuery({
    queryKey: [RULES_KEY],
    queryFn: () => request<{ results: RuleRecord[] }>("get", "/rules"),
    refetchOnWindowFocus: false,
  });
  return { query, rules: query.data?.results ?? [] };
}

export function useRule(id?: string) {
  const request = useRequest();
  const query = useAuthenticatedQuery({
    queryKey: [RULES_KEY, id],
    queryFn: () => request<RuleRecord>("get", `/rules/${id}`),
    enabled: !!id && id !== "new",
    refetchOnWindowFocus: false,
  });
  return { query, rule: query.data };
}

export function useRuleVersions(id?: string) {
  const request = useRequest();
  const query = useAuthenticatedQuery({
    queryKey: [RULES_KEY, id, "versions"],
    queryFn: () => request<{ results: RuleVersionRecord[] }>("get", `/rules/${id}/versions`),
    enabled: !!id && id !== "new",
  });
  return { query, versions: query.data?.results ?? [] };
}

export function useRuleMutation() {
  const request = useRequest();
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries([RULES_KEY]);

  const createRule = useMutation(
    (data: { rule: Rule; message?: string }) => request<RuleRecord>("post", "/rules", data),
    { onSuccess: invalidate },
  );
  const updateRule = useMutation(
    ({ id, ...data }: { id: string; rule?: Rule; name?: string; priority?: number; is_active?: boolean; message?: string }) =>
      request<RuleRecord>("patch", `/rules/${id}`, data),
    { onSuccess: invalidate },
  );
  const deleteRule = useMutation((id: string) => request<unknown>("delete", `/rules/${id}`), { onSuccess: invalidate });
  const validateRule = useMutation((rule: Rule) => request<ValidationResult>("post", "/rules/validate", { rule }));
  const evaluateRule = useMutation(({ id, ...ctx }: EvaluationContext & { id: string }) =>
    request<EvaluationResult>("post", `/rules/${id}/evaluate`, ctx),
  );

  return { createRule, updateRule, deleteRule, validateRule, evaluateRule };
}

export function useCustomBlocks() {
  const request = useRequest();
  const query = useAuthenticatedQuery({
    queryKey: [BLOCKS_KEY],
    queryFn: () => request<{ results: BlockRecord[] }>("get", "/blocks"),
    refetchOnWindowFocus: false,
  });
  return { query, blocks: query.data?.results ?? [] };
}

export function useCustomBlockMutation() {
  const request = useRequest();
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries([BLOCKS_KEY]);

  const createBlock = useMutation((block: CustomBlock) => request<BlockRecord>("post", "/blocks", { block }), { onSuccess: invalidate });
  const updateBlock = useMutation((block: CustomBlock) => request<BlockRecord>("patch", `/blocks/${block.key}`, { block }), { onSuccess: invalidate });
  const deleteBlock = useMutation((key: string) => request<unknown>("delete", `/blocks/${key}`), { onSuccess: invalidate });

  return { createBlock, updateBlock, deleteBlock };
}
