import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { query, hashPassword } from "./db";
import type { ApiErrorResponse, Role, SessionUser } from "./contracts";

export const SESSION_COOKIE_NAME = "scraplink_session";

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    "scraplink-local-dev-secret-change-in-production-2026"
  );
}

interface SessionPayload {
  userId: string;
  exp: number;
}

export function signSessionToken(userId: string): string {
  const payload: SessionPayload = {
    userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.userId || typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUserById(userId: string): Promise<SessionUser | null> {
  const { rows } = await query<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    is_demo: boolean;
    role: Role;
    campus_id: string;
    campus_name: string;
    service_area: string;
    department: string | null;
    buyer_profile_id: string | null;
    ai_segregation_access: boolean;
    service_location_id: string | null;
    service_location_name: string | null;
  }>(
    `SELECT
       u.id, u.email, u.full_name, u.phone, u.is_demo,
       u.ai_segregation_access, u.service_location_id,
       sl.name AS service_location_name,
       m.role, m.campus_id, m.department,
       c.name AS campus_name, c.service_area,
       bp.id AS buyer_profile_id
     FROM users u
     JOIN campus_memberships m ON m.user_id = u.id
     JOIN campuses c ON c.id = m.campus_id
     LEFT JOIN buyer_profiles bp ON bp.user_id = u.id
     LEFT JOIN campus_locations sl ON sl.id = u.service_location_id
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  );

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    campusId: row.campus_id,
    campusName: row.campus_name,
    serviceArea: row.service_area,
    department: row.department,
    buyerProfileId: row.buyer_profile_id,
    isDemo: row.is_demo,
    aiSegregationAccess: Boolean(row.ai_segregation_access || row.role === "operator"),
    serviceLocationId: row.service_location_id,
    serviceLocationName: row.service_location_name,
  };
}

export async function getCurrentSessionUser(request?: Request): Promise<SessionUser | null> {
  // 1. Optional Supabase Bearer token support when configured
  const authHeader = request?.headers.get("authorization");
  if (
    authHeader?.startsWith("Bearer ") &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    const { data } = await supabase.auth.getUser(authHeader.slice(7));
    if (data.user?.email) {
      const { rows } = await query<{ id: string }>(
        "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
        [data.user.email]
      );
      if (rows[0]) {
        return getSessionUserById(rows[0].id);
      }
    }
  }

  // 2. HTTP-only signed session cookie
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  return getSessionUserById(payload.userId);
}

export async function authenticateWithPassword(
  email: string,
  password: string
): Promise<SessionUser | null> {
  const { rows } = await query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
    [email.trim()]
  );
  const row = rows[0];
  if (!row) return null;
  const candidateHash = hashPassword(password);
  if (row.password_hash !== candidateHash) return null;
  return getSessionUserById(row.id);
}

export function apiError(
  status: number,
  code: ApiErrorResponse["code"],
  error: string,
  fieldErrors?: Record<string, string>
): NextResponse<ApiErrorResponse> {
  return NextResponse.json({ error, code, ...(fieldErrors ? { fieldErrors } : {}) }, { status });
}

export async function requireRole(
  allowedRoles: Role[],
  request?: Request
): Promise<{ user: SessionUser } | { response: NextResponse<ApiErrorResponse> }> {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return {
      response: apiError(401, "UNAUTHORIZED", "Authentication required. Please sign in."),
    };
  }
  if (!allowedRoles.includes(user.role)) {
    return {
      response: apiError(
        403,
        "FORBIDDEN",
        `Access denied for role '${user.role}'. Required: ${allowedRoles.join(", ")}.`
      ),
    };
  }
  return { user };
}

export async function requireAiSegregationAccess(
  request?: Request
): Promise<{ user: SessionUser } | { response: NextResponse<ApiErrorResponse> }> {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return {
      response: apiError(401, "UNAUTHORIZED", "Authentication required. Please sign in."),
    };
  }
  if (user.role !== "operator" && !user.aiSegregationAccess) {
    return {
      response: apiError(
        403,
        "FORBIDDEN",
        "AI Segregation is restricted to campus admins and individually authorised staff."
      ),
    };
  }
  return { user };
}

export function isDemoModeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE !== "false";
}
