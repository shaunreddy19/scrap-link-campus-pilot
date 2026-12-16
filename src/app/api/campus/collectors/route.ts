import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
    department: string | null;
    active_jobs: string;
  }>(
    `SELECT u.id, u.full_name, u.email, u.phone, m.department,
            COUNT(ca.id) FILTER (WHERE ca.status = 'active')::text AS active_jobs
     FROM users u
     JOIN campus_memberships m ON m.user_id = u.id
     LEFT JOIN collector_assignments ca ON ca.collector_id = u.id AND ca.status = 'active'
     WHERE m.campus_id = $1 AND m.role = 'collector'
     GROUP BY u.id, m.department
     ORDER BY u.full_name`,
    [auth.user.campusId]
  );

  return NextResponse.json({
    collectors: rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      department: r.department,
      activeJobs: Number(r.active_jobs),
    })),
  });
}
