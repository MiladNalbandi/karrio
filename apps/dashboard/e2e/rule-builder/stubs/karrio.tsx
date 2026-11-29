/** Test double for packages/hooks/karrio.tsx: an axios-like client backed by the fake API. */
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { handle, HttpError } from "./api";

const axios = {
  async request({ method, url, data }: { method: string; url: string; data?: unknown }) {
    await new Promise((r) => setTimeout(r, 5));
    try {
      return { data: await handle(method, url, data === undefined ? undefined : JSON.parse(JSON.stringify(data))) };
    } catch (e) {
      if (e instanceof HttpError) throw Object.assign(new Error(e.message), { response: { status: e.status, data: e.data } });
      throw e;
    }
  },
};

export function useKarrio() { return { axios, isAuthenticated: true } as any; }
export function useAuthenticatedQuery(options: UseQueryOptions<any, any, any> & { requireAuth?: boolean }) {
  const { requireAuth: _r, ...rest } = options as any;
  return useQuery(rest);
}
