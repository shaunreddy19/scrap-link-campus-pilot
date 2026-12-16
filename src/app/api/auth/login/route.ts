import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiError,
  authenticateWithPassword,
  getSessionUserById,
  isDemoModeEnabled,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { parseJsonBody } from "@/lib/validation";

const loginSchema = z.union([
  z.object({
    email: z.string().email("Enter a valid email address."),
    password: z.string().min(1, "Password is required."),
  }),
  z.object({
    demoUserId: z.string().min(1, "Demo user ID is required."),
  }),
]);

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, loginSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  let user = null;

  if ("demoUserId" in parsed.data) {
    if (!isDemoModeEnabled()) {
      return apiError(403, "FORBIDDEN", "Demo quick sign-in is disabled in this environment.");
    }
    const candidate = await getSessionUserById(parsed.data.demoUserId);
    if (!candidate || !candidate.isDemo) {
      return apiError(401, "UNAUTHORIZED", "Invalid demo account.");
    }
    user = candidate;
  } else {
    user = await authenticateWithPassword(parsed.data.email, parsed.data.password);
    if (!user) {
      return apiError(401, "UNAUTHORIZED", "Invalid email or password.");
    }
  }

  const token = signSessionToken(user.id);
  const response = NextResponse.json({ user });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}
