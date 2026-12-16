import type { ApiErrorResponse } from "./contracts";

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: ApiErrorResponse["code"];
  fieldErrors?: Record<string, string>;
}

export async function apiFetch<T>(
  url: string,
  options?: RequestInit
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        ...(options?.body ? { "Content-Type": "application/json" } : {}),
        ...(options?.headers ?? {}),
      },
      credentials: "same-origin",
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = json as Partial<ApiErrorResponse>;
      return {
        ok: false,
        status: res.status,
        error: err.error || `Request failed (${res.status})`,
        code: err.code || "INTERNAL_ERROR",
        fieldErrors: err.fieldErrors,
      };
    }

    return { ok: true, status: res.status, data: json as T };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "Network error — could not reach the SCRAP-LINK server. Please retry.",
      code: "INTERNAL_ERROR",
    };
  }
}

export function roleHomePath(role: string): string {
  switch (role) {
    case "requester":
      return "/requester";
    case "operator":
      return "/operator";
    case "collector":
      return "/collector";
    case "sorting_staff":
      return "/sorting";
    case "buyer":
      return "/buyer";
    default:
      return "/";
  }
}
