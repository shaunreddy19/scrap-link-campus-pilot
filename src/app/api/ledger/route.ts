import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(
    ["requester", "operator", "collector", "sorting_staff", "buyer"],
    request
  );
  if ("response" in auth) return auth.response;

  const isOperator = auth.user.role === "operator";
  const sql = isOperator
    ? `SELECT le.*, u.full_name AS user_name
       FROM ledger_entries le
       JOIN users u ON u.id = le.user_id
       WHERE le.campus_id = $1
       ORDER BY le.created_at DESC`
    : `SELECT le.*, u.full_name AS user_name
       FROM ledger_entries le
       JOIN users u ON u.id = le.user_id
       WHERE le.campus_id = $1 AND le.user_id = $2
       ORDER BY le.created_at DESC`;

  const params = isOperator ? [auth.user.campusId] : [auth.user.campusId, auth.user.id];

  const { rows } = await query<{
    id: string;
    campus_id: string;
    user_id: string;
    user_name: string;
    transaction_id: string | null;
    pickup_id: string | null;
    entry_type: string;
    amount_paise: number;
    description: string;
    status: string;
    created_at: string;
  }>(sql, params);

  const totalPendingPaise = rows
    .filter((r) => r.status === "pending")
    .reduce((sum, r) => sum + r.amount_paise, 0);
  const totalSettledPaise = rows
    .filter((r) => r.status === "settled")
    .reduce((sum, r) => sum + r.amount_paise, 0);

  const payoutProviderConfigured = Boolean(process.env.PAYOUT_PROVIDER_API_KEY);

  return NextResponse.json({
    entries: rows.map((r) => ({
      id: r.id,
      campusId: r.campus_id,
      userId: r.user_id,
      userName: r.user_name,
      transactionId: r.transaction_id,
      pickupId: r.pickup_id,
      entryType: r.entry_type,
      amountPaise: r.amount_paise,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
    })),
    summary: {
      totalPendingPaise,
      totalSettledPaise,
      totalPaise: totalPendingPaise + totalSettledPaise,
    },
    payoutIntegration: {
      configured: payoutProviderConfigured,
      mode: payoutProviderConfigured ? "live_payouts" : "demo_credits",
      providerName: payoutProviderConfigured ? (process.env.PAYOUT_PROVIDER_NAME || "Configured Payout Gateway") : null,
      requiredSetup:
        "No live payout provider is configured. Credits shown are demo ledger credits. To transfer actual INR to resident UPI/bank accounts, configure PAYOUT_PROVIDER_API_KEY, PAYOUT_PROVIDER_SECRET, and webhook signing for an approved payout gateway (e.g., RazorpayX or Cashfree Payouts).",
    },
  });
}
