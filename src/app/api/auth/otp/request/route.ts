import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isDemoModeEnabled } from "@/lib/auth";
import { query } from "@/lib/db";

const DEMO_OTP_CODE = "123456";

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

const requestOtpSchema = z.object({
  phone: z.string().min(7, "Enter a valid phone number."),
});

export async function POST(request: Request) {
  if (!isDemoModeEnabled()) {
    return apiError(
      403,
      "FORBIDDEN",
      "Demo phone OTP sign-in is disabled outside Demo Mode. Use standard account sign-in or configure an SMS OTP provider."
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = requestOtpSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid phone number.", {
      phone: parsed.error.issues[0]?.message || "Invalid phone number.",
    });
  }

  const targetDigits = normalizePhone(parsed.data.phone);
  const { rows } = await query<{
    id: string;
    full_name: string;
    phone: string | null;
    role: string;
  }>(
    `SELECT u.id, u.full_name, u.phone, m.role
     FROM users u
     JOIN campus_memberships m ON m.user_id = u.id
     WHERE u.is_demo = TRUE AND u.phone IS NOT NULL`
  );

  const match = rows.find((r) => r.phone && normalizePhone(r.phone) === targetDigits);
  if (!match) {
    return apiError(
      404,
      "NOT_FOUND",
      "No seeded demo account matches that phone number. Try +91-98640-11001 (Resident).",
      { phone: "Phone number not found in demo directory." }
    );
  }

  return NextResponse.json({
    sent: true,
    simulated: true,
    demoMode: true,
    demoOtp: DEMO_OTP_CODE,
    maskedPhone: match.phone,
    accountName: match.full_name,
    role: match.role,
    notice: "Demo OTP flow (no live SMS gateway configured). Enter 123456 to complete sign-in.",
  });
}
