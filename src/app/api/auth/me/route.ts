import { NextResponse } from "next/server";
import { getCurrentSessionUser, isDemoModeEnabled } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const user = await getCurrentSessionUser(request);
  const demoMode = isDemoModeEnabled();

  let demoAccounts: Array<{
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    role: string;
    department: string | null;
  }> = [];

  if (demoMode) {
    const res = await query<{
      id: string;
      email: string;
      full_name: string;
      phone: string | null;
      role: string;
      department: string | null;
    }>(
      `SELECT u.id, u.email, u.full_name, u.phone, m.role, m.department
       FROM users u
       JOIN campus_memberships m ON m.user_id = u.id
       WHERE u.is_demo = TRUE
       ORDER BY CASE m.role
         WHEN 'requester' THEN 1
         WHEN 'operator' THEN 2
         WHEN 'collector' THEN 3
         WHEN 'sorting_staff' THEN 4
         WHEN 'buyer' THEN 5
       END, u.id`
    );
    demoAccounts = res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      phone: r.phone,
      role: r.role,
      department: r.department,
    }));
  }

  return NextResponse.json({
    user,
    demoMode,
    demoAccounts,
  });
}
