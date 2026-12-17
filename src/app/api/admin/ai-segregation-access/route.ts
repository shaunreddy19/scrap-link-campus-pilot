import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { query, recordAudit, withTransaction } from "@/lib/db";

const updateAccessSchema = z.object({
  userId: z.string().min(1),
  aiSegregationAccess: z.boolean(),
});

/**
 * GET /api/admin/ai-segregation-access
 * Campus Admin (operator) lists campus accounts and their AI Segregation access flag.
 */
export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    full_name: string;
    email: string;
    role: string;
    department: string | null;
    ai_segregation_access: boolean;
  }>(
    `SELECT u.id, u.full_name, u.email, m.role, m.department, u.ai_segregation_access
     FROM users u
     JOIN campus_memberships m ON m.user_id = u.id
     WHERE m.campus_id = $1
     ORDER BY CASE m.role
       WHEN 'operator' THEN 1
       WHEN 'sorting_staff' THEN 2
       WHEN 'collector' THEN 3
       WHEN 'requester' THEN 4
       WHEN 'buyer' THEN 5
     END, u.full_name ASC`,
    [auth.user.campusId]
  );

  return NextResponse.json({
    users: rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      role: r.role,
      department: r.department,
      aiSegregationAccess: r.role === "operator" ? true : Boolean(r.ai_segregation_access),
      isAdmin: r.role === "operator",
    })),
  });
}

/**
 * PATCH /api/admin/ai-segregation-access
 * Campus Admin (operator) grants or revokes AI Segregation access for a specific account.
 */
export async function PATCH(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = updateAccessSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Valid userId and aiSegregationAccess boolean are required.");
  }

  const result = await withTransaction(async (tx) => {
    const targetRes = await tx.query<{ id: string; full_name: string; role: string }>(
      `SELECT u.id, u.full_name, m.role
       FROM users u
       JOIN campus_memberships m ON m.user_id = u.id
       WHERE u.id = $1 AND m.campus_id = $2`,
      [parsed.data.userId, auth.user.campusId]
    );
    const target = targetRes.rows[0];
    if (!target) {
      return { error: apiError(404, "NOT_FOUND", "User not found in this campus.") };
    }
    if (target.role === "operator" && !parsed.data.aiSegregationAccess) {
      return {
        error: apiError(409, "INVALID_TRANSITION", "Campus admins retain AI Segregation access."),
      };
    }

    await tx.query("UPDATE users SET ai_segregation_access = $1 WHERE id = $2", [
      parsed.data.aiSegregationAccess,
      target.id,
    ]);

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: parsed.data.aiSegregationAccess
        ? "ai_segregation.access_granted"
        : "ai_segregation.access_revoked",
      entityType: "user",
      entityId: target.id,
      payload: { targetName: target.full_name, targetRole: target.role },
    });

    return {
      userId: target.id,
      fullName: target.full_name,
      aiSegregationAccess: parsed.data.aiSegregationAccess,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
