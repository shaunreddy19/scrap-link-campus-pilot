import { z } from "zod";
import { apiError } from "./auth";
import type { NextResponse } from "next/server";
import type { ApiErrorResponse } from "./contracts";

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fields[key]) {
      fields[key] = issue.message;
    }
  }
  return fields;
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T
): Promise<
  | { data: z.infer<T>; errorResponse?: undefined }
  | { data?: undefined; errorResponse: NextResponse<ApiErrorResponse> }
> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      errorResponse: apiError(400, "VALIDATION_ERROR", "Request body must be valid JSON."),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      errorResponse: apiError(
        400,
        "VALIDATION_ERROR",
        "Please fix the highlighted validation errors.",
        zodFieldErrors(parsed.error)
      ),
    };
  }
  return { data: parsed.data };
}
