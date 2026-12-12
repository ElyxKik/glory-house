import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/same-origin";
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
  const { data: studentData } = await admin.from("students").select("id,classes!students_class_id_fkey(name,level)").eq("id", studentId).maybeSingle();
  const student = Array.isArray(studentData) ? studentData[0] : studentData;
  if (!student) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });
  const schoolClass = Array.isArray(student.classes) ? student.classes[0] : student.classes;
  const rawLevel = schoolClass?.level ?? "";
  const feeLevel = rawLevel === "Crèche" ? "Maternelle" : rawLevel;
  const [{ data: schedule, error: scheduleError }, { data: allocations, error: allocationError }, { data: payments, error: paymentError }] = await Promise.all([
    admin.from("student_fee_level_schedules").select("*").eq("level", feeLevel).maybeSingle(),
    admin.from("student_fee_payment_allocations").select("transaction_id,installment_no,amount").eq("student_id", studentId),
    admin.from("financial_transactions").select("id,label,amount,currency,status,created_at").eq("student_id", studentId).eq("category", "Paiement élève").eq("kind", "income").order("created_at", { ascending: false })
  ]);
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
    className: schoolClass?.name ?? "",
    level: rawLevel,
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
  if (role !== "finance") return NextResponse.json({ error: "La modification d’un paiement est réservée à la Finance." }, { status: 403 });

  try {
    const body = await request.json();
    const label = typeof body?.label === "string" ? body.label.trim() : "";
    if (!isId(body?.transactionId) || typeof body?.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0 || body.amount > 1_000_000 || !label || label.length > 200) {
      return NextResponse.json({ error: "Vérifiez le montant et le libellé du paiement." }, { status: 400 });
    }
    const { error } = await db.rpc("update_student_fee_payment", {
      p_transaction_id: body.transactionId,
      p_amount: body.amount,
      p_label: label,
      p_updated_by: user.id
    });
    if (error) {
      const message = error.message.includes("solde restant") ? "Le nouveau montant dépasse le solde restant des frais scolaires de cet élève."
        : error.code === "42501" ? "Votre rôle ne permet pas de modifier ce paiement."
        : error.code === "P0002" ? "Paiement introuvable ou non modifiable."
        : "Modification du paiement impossible. Vérifiez les migrations Supabase.";
      return NextResponse.json({ error: message }, { status: error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Modification du paiement impossible." }, { status: 400 });
  }
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
