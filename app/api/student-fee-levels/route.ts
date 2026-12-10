import { sameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { studentFeeLevels } from "@/lib/types";
import { NextResponse } from "next/server";

async function getUserAndRole() {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { db, user: null, role: null };
  const { data } = await db.from("profiles").select("role").eq("id", user.id).single();
  return { db, user, role: data?.role as string | null };
}

export async function GET() {
  const { user, role } = await getUserAndRole();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  if (!(["finance", "principal_admin"] as string[]).includes(role ?? "")) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const { data, error } = await createAdminClient().from("student_fee_level_schedules").select("*").order("level");
  if (error) return NextResponse.json({ error: "Chargement des montants par niveau impossible." }, { status: 500 });
  return NextResponse.json({ schedules: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
  const { db, user, role } = await getUserAndRole();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  if (role !== "finance") return NextResponse.json({ error: "La modification des montants est réservée à la Finance." }, { status: 403 });

  try {
    const body = await request.json();
    if (!studentFeeLevels.some(level => level === body?.level) || !Array.isArray(body?.amounts) || body.amounts.length !== 3 || body.amounts.some((amount: unknown) => typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000) || body.amounts.reduce((sum: number, amount: number) => sum + amount, 0) <= 0) {
      return NextResponse.json({ error: "Saisissez un montant positif ou nul pour chacune des trois tranches." }, { status: 400 });
    }

    const admin = createAdminClient();
    const [{ data: pupils, error: pupilsError }, { data: allocations, error: allocationsError }] = await Promise.all([
      admin.from("students").select("id,classes!students_class_id_fkey(level)"),
      admin.from("student_fee_payment_allocations").select("student_id,installment_no,amount")
    ]);
    if (pupilsError || allocationsError) return NextResponse.json({ error: "Impossible de vérifier les paiements déjà affectés." }, { status: 500 });

    const levelsByStudent = new Map<string, string | null>();
    for (const pupil of pupils ?? []) {
      const schoolClass = Array.isArray(pupil.classes) ? pupil.classes[0] : pupil.classes;
      const level = schoolClass?.level === "Crèche" ? "Maternelle" : schoolClass?.level;
      levelsByStudent.set(pupil.id, level ?? null);
    }
    const alreadyPaid = new Map<string, number[]>();
    for (const allocation of allocations ?? []) {
      if (levelsByStudent.get(allocation.student_id) !== body.level) continue;
      const amounts = alreadyPaid.get(allocation.student_id) ?? [0, 0, 0];
      amounts[allocation.installment_no - 1] += Number(allocation.amount);
      alreadyPaid.set(allocation.student_id, amounts);
    }
    if ([...alreadyPaid.values()].some(paid => body.amounts.some((amount: number, index: number) => amount < paid[index]))) {
      return NextResponse.json({ error: "Un montant ne peut pas être inférieur à une somme déjà payée dans cette tranche pour ce niveau." }, { status: 409 });
    }

    const [installment_1_amount, installment_2_amount, installment_3_amount] = body.amounts;
    const { data, error } = await db.from("student_fee_level_schedules").update({
      installment_1_amount, installment_2_amount, installment_3_amount, updated_by: user.id, updated_at: new Date().toISOString()
    }).eq("level", body.level).select("level").maybeSingle();
    if (error) return NextResponse.json({ error: "La modification des montants a échoué." }, { status: 400 });
    if (!data) return NextResponse.json({ error: "Configuration introuvable pour ce niveau. Appliquez les migrations." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Modification des montants impossible." }, { status: 400 });
  }
}
