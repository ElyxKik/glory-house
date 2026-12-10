import { sameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/date";
import { NextResponse } from "next/server";

const scheduleFields = ["installment_1_amount", "installment_2_amount", "installment_3_amount"] as const;

async function getFinanceUser() {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { db, user: null, role: null };
  const { data } = await db.from("profiles").select("role").eq("id", user.id).single();
  return { db, user, role: data?.role as string | null };
}

export async function GET(request: Request) {
  const { user, role } = await getFinanceUser();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  if (!["finance", "principal_admin"].includes(role ?? "")) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const studentId = new URL(request.url).searchParams.get("studentId") ?? "";
  if (!isId(studentId)) return NextResponse.json({ error: "Élève invalide." }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: studentData }, { data: schedule, error: scheduleError }, { data: allocations, error: allocationError }, { data: payments, error: paymentError }] = await Promise.all([
    admin.from("students").select("id,classes!students_class_id_fkey(name,level)").eq("id", studentId).maybeSingle(),
    admin.from("student_fee_schedules").select("*").eq("student_id", studentId).maybeSingle(),
    admin.from("student_fee_payment_allocations").select("transaction_id,installment_no,amount").eq("student_id", studentId),
    admin.from("financial_transactions").select("id,label,amount,currency,status,created_at").eq("student_id", studentId).eq("category", "Paiement élève").eq("kind", "income").order("created_at", { ascending: false })
  ]);
  const student = Array.isArray(studentData) ? studentData[0] : studentData;
  if (!student) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });
  if (scheduleError || allocationError || paymentError) return NextResponse.json({ error: "Chargement de l’échéancier impossible." }, { status: 500 });
  if (!schedule) return NextResponse.json({ error: "Aucun échéancier n’est configuré pour le degré de cette classe." }, { status: 409 });

  const paid = [0, 0, 0];
  const paymentAllocations = new Map<string, { number: number; amount: number }[]>();
  for (const allocation of allocations ?? []) {
    paid[allocation.installment_no - 1] += Number(allocation.amount);
    const rows = paymentAllocations.get(allocation.transaction_id) ?? [];
    rows.push({ number: allocation.installment_no, amount: Number(allocation.amount) });
    paymentAllocations.set(allocation.transaction_id, rows);
  }
  const amounts = scheduleFields.map(field => Number(schedule[field]));
  return NextResponse.json({
    studentId,
    className: student.classes?.name ?? "",
    level: student.classes?.level ?? "",
    currency: "USD",
    installments: amounts.map((amount, index) => ({ number: index + 1, amount, paid: paid[index], remaining: Math.max(amount - paid[index], 0) })),
    history: (payments ?? []).map(payment => ({
      id: payment.id,
      label: payment.label,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      date: formatDate(payment.created_at, true),
      installments: paymentAllocations.get(payment.id) ?? []
    }))
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
  const { db, user, role } = await getFinanceUser();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  if (role !== "finance") return NextResponse.json({ error: "La modification des tranches est réservée à la Finance." }, { status: 403 });

  try {
    const body = await request.json();
    if (!isId(body?.studentId) || !Array.isArray(body?.amounts) || body.amounts.length !== 3 || body.amounts.some((amount: unknown) => typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000) || body.amounts.reduce((sum: number, amount: number) => sum + amount, 0) <= 0) {
      return NextResponse.json({ error: "Saisissez un montant positif ou nul pour chacune des trois tranches." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: allocations, error: allocationError } = await admin.from("student_fee_payment_allocations").select("installment_no,amount").eq("student_id", body.studentId);
    if (allocationError) throw allocationError;
    const paid = [0, 0, 0];
    for (const allocation of allocations ?? []) paid[allocation.installment_no - 1] += Number(allocation.amount);
    if (body.amounts.some((amount: number, index: number) => amount < paid[index])) {
      return NextResponse.json({ error: "Une tranche ne peut pas être fixée sous le montant déjà payé." }, { status: 409 });
    }

    const [installment_1_amount, installment_2_amount, installment_3_amount] = body.amounts;
    const { data, error } = await db.from("student_fee_schedules").update({
      installment_1_amount, installment_2_amount, installment_3_amount, updated_by: user.id, updated_at: new Date().toISOString()
    }).eq("student_id", body.studentId).select("student_id").maybeSingle();
    if (error) return NextResponse.json({ error: "La modification de l’échéancier a échoué." }, { status: 400 });
    if (!data) return NextResponse.json({ error: "Échéancier introuvable pour cet élève." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Modification de l’échéancier impossible." }, { status: 400 });
  }
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
