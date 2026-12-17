import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiError,
  getSessionUserById,
  isDemoModeEnabled,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { query } from "@/lib/db";

const DEMO_OTP_CODE = "123456";

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

const verifyOtpSchema = z.object({
  phone: z.string().min(7, "Phone number is required."),
  otp: z.string().trim().min(4, "Enter the 6-digit demo OTP."),
});

export async function POST(request: Request) {
  if (!isDemoModeEnabled()) {
    return apiError(
      403,
      "FORBIDDEN",
      "Demo phone OTP verification is disabled outside Demo Mode."
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = verifyOtpSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid input.");
  }

  if (parsed.data.otp !== DEMO_OTP_CODE) {
    return apiError(401, "UNAUTHORIZED", "Invalid demo OTP. Enter 123456 to sign in.", {
      otp: "Incorrect OTP code (demo code is 123456).",
    });
  }

  const targetDigits = normalizePhone(parsed.data.phone);
  const { rows } = await query<{ id: string; phone: string | null }>(
    "SELECT id, phone FROM users WHERE is_demo = TRUE AND phone IS NOT NULL"
  );
  const match = rows.find((r) => r.phone && normalizePhone(r.phone) === targetDigits);
  if (!match) {
    return apiError(404, "NOT_FOUND", "Demo account not found for that phone number.");
  }

  const user = await getSessionUserById(match.id);
  if (!user) {
    return apiError(404, "NOT_FOUND", "User membership not found.");
  }

  const token = signSessionToken(user.id);
  const res = NextResponse.json({ user, simulatedOtp: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
