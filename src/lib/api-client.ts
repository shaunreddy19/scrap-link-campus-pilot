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

export function roleHomePath(role: string, aiSegregationAccess?: boolean): string {
  switch (role) {
    case "requester":
      return "/dashboard";
    case "operator":
      return "/operator";
    case "collector":
      return "/collector";
    case "sorting_staff":
      return aiSegregationAccess ? "/ai-segregation" : "/sorting";
    case "buyer":
      return "/buyer";
    default:
      return "/signin";
  }
}

export function canUserAccessPath(
  user: { role: string; aiSegregationAccess?: boolean },
  rawPath: string | null | undefined
): boolean {
  if (!rawPath || !rawPath.startsWith("/") || rawPath.startsWith("//")) return false;
  const pathname = rawPath.split("?")[0];
  if (pathname === "/about" || pathname === "/about-us" || pathname === "/roadmap") return true;
  if (pathname === "/dashboard") return user.role === "requester" || user.role === "operator";
  if (pathname.startsWith("/requester")) return user.role === "requester" || user.role === "operator";
  if (pathname.startsWith("/operator")) return user.role === "operator";
  if (pathname.startsWith("/collector")) return user.role === "collector" || user.role === "operator";
  if (pathname.startsWith("/sorting")) return user.role === "sorting_staff" || user.role === "operator";
  if (pathname.startsWith("/ai-segregation")) {
    return user.role === "operator" || Boolean(user.aiSegregationAccess);
  }
  if (pathname.startsWith("/buyer")) return user.role === "buyer" || user.role === "operator";
  if (pathname.startsWith("/handovers")) return user.role === "buyer" || user.role === "operator";
  return false;
}
