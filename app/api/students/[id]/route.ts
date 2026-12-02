import { NextResponse } from "next/server";
import { formatDate } from "@/lib/date";
import { sameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { studentStatuses } from "@/lib/types";

type Context = { params: Promise<{ id: string }> };
const noStore = { "Cache-Control": "no-store" };

async function getAccess() {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { db, role: null };
  const { data } = await db.from("profiles").select("role").eq("id", user.id).single();
  return { db, role: data?.role ?? null };
}

function validId(id: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}

export async function GET(_request: Request, { params }: Context) {
  const { db, role } = await getAccess();
  if (!["principal_admin", "direction", "finance"].includes(role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const { id } = await params;
  if (!validId(id)) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });

  const finance = role === "finance";
  const canReadPayments = role !== "direction";
  const studentQuery = finance
    ? createAdminClient().from("students").select("id,registration_number,full_name,gender,status,enrolled_at,classes!students_class_id_fkey(name,level)")
    : db.from("students").select("id,registration_number,full_name,gender,status,enrolled_at,guardian_name,guardian_phone,guardian_email,classes!students_class_id_fkey(name,level)");
  const { data: rawStudent, error } = await studentQuery.eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de charger la fiche." }, { status: 500 });
  if (!rawStudent) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });

  const student = rawStudent as unknown as {
    id: string; registration_number: string | null; full_name: string; gender: string | null; status: string; enrolled_at: string;
    guardian_email?: string | null; guardian_name?: string | null; guardian_phone?: string | null;
    classes: { name: string; level: string | null } | null;
  };
  const payments = [];
  if (canReadPayments) {
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error: paymentError } = await db.from("financial_transactions")
        .select("id,label,amount,currency,status,created_at")
        .eq("student_id", id).eq("category", "Paiement élève").eq("kind", "income")
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (paymentError) return NextResponse.json({ error: "Impossible de charger les paiements." }, { status: 500 });
      payments.push(...data.map(payment => ({ ...payment, date: formatDate(payment.created_at, true) })));
      if (data.length < pageSize) break;
    }
  }

  return NextResponse.json({
    id: student.id,
    registrationNumber: student.registration_number,
    name: student.full_name,
    gender: student.gender,
    status: student.status,
    className: student.classes?.name,
    level: student.classes?.level,
    registeredAt: formatDate(student.enrolled_at),
    guardian: student.guardian_name,
    guardianEmail: student.guardian_email,
    phone: student.guardian_phone,
    payments: canReadPayments ? payments : null
  }, { headers: noStore });
}

export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const { db, role } = await getAccess();
  if (role !== "direction" && role !== "principal_admin") {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const { id } = await params;
  if (!validId(id)) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!studentStatuses.some(status => status === body?.status)) {
    return NextResponse.json({ error: "Sélectionnez un statut valide." }, { status: 400 });
  }
  const { data, error } = await db.from("students").update({ status: body.status }).eq("id", id).select("status").maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de modifier le statut." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Élève introuvable." }, { status: 404 });
  return NextResponse.json({ status: data.status }, { headers: noStore });
}
