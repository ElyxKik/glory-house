import { isEmail, sendGloryHouseEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { classLevels, isCurrency, studentStatuses } from "@/lib/types";
import { formatDate } from "@/lib/date";

export async function GET() {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  const results = await Promise.all([db.from("profiles").select("id,full_name,role").eq("id", user.id).single(), db.from("classes").select("*").order("created_at", { ascending: false }), db.from("students").select("*").order("created_at", { ascending: false }), db.from("school_requests").select("*").order("created_at", { ascending: false }), db.from("financial_transactions").select("*").order("created_at", { ascending: false }), db.from("profiles").select("id,full_name")]);
  if (results.some(r => r.error)) return NextResponse.json({ error: "Chargement des données impossible." }, { status: 500 });
  const profile = results[0].data as unknown as { full_name: string; role: string };
  const classes = results[1].data as unknown as Record<string, any>[];
  const students = results[2].data as unknown as Record<string, any>[];
  const profiles = results[5].data as unknown as { id: string; full_name: string }[];
  const profileNames = new Map(profiles.map(p => [p.id, p.full_name]));
  const financialRows = results[4].data as unknown as Record<string, any>[];
  const installmentMap = new Map<string, { number: number; amount: number }[]>();
  if (["finance", "principal_admin"].includes(profile.role)) {
    const transactionIds = financialRows.filter(transaction => transaction.category === "Paiement élève").map(transaction => transaction.id);
    if (transactionIds.length) {
      const { data: allocations, error: allocationError } = await db.from("student_fee_payment_allocations")
        .select("transaction_id,installment_no,amount").in("transaction_id", transactionIds);
      if (allocationError) return NextResponse.json({ error: "Chargement des tranches payées impossible." }, { status: 500 });
      for (const allocation of allocations ?? []) {
        const items = installmentMap.get(allocation.transaction_id) ?? [];
        items.push({ number: allocation.installment_no, amount: Number(allocation.amount) });
        installmentMap.set(allocation.transaction_id, items);
      }
    }
  }
  return NextResponse.json({ role: profile.role, name: profile.full_name,
    classes: classes.map(c => ({ ...c, teacher: c.teacher ?? "", students: students.filter(s => s.class_id === c.id).length })),
    students: students.map(s => ({ id: s.id, registrationNumber: s.registration_number ?? null, enrolledAt: s.enrolled_at, name: s.full_name, gender: s.gender ?? "", className: classes.find(c => c.id === s.class_id)?.name ?? "", guardian: s.guardian_name ?? "", guardianEmail: s.guardian_email ?? "", phone: s.guardian_phone ?? "", status: s.status ?? "Actif" })),
    requests: (results[3].data as unknown as Record<string, any>[]).map(r => ({ ...r, category: r.category ?? "", requestedBy: profileNames.get(r.requested_by) ?? "Auteur inconnu", createdAt: formatDate(r.created_at, true) })),
    transactions: profile.role === "direction" ? [] : financialRows.map(t => ({ ...t, studentId: t.student_id ?? null, installments: installmentMap.get(t.id) ?? [], date: formatDate(t.created_at, true) })), users: []
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  try {
    const db = await createServerSupabaseClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
    const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).single();
    const { action, value: v, id, amount, approved } = await request.json();
    const permissions: Record<string, string[]> = { addStudent: ["direction", "principal_admin", "finance"], updateStudent: ["direction", "principal_admin", "finance"], addClass: ["direction", "principal_admin"], updateClass: ["direction", "principal_admin"], deleteClass: ["direction", "principal_admin"], addRequest: ["direction"], decideRequest: ["principal_admin"], addTransaction: ["finance"], decideTransaction: ["principal_admin"] };
    if (!permissions[action]?.includes(profile?.role)) return NextResponse.json({ error: "Permission refusée." }, { status: 403 });
    let result;
    let warning: string | undefined;
    if (action === "addClass") {
      if (!isValidClass(v)) return NextResponse.json({ error: "Vérifiez le nom, le degré et le titulaire." }, { status: 400 });
      result = await db.from("classes").insert({ name: v.name.trim(), level: v.level, teacher: v.teacher.trim() });
    }
    if (action === "updateClass") {
      if (!isValidId(id) || !isValidClass(v)) return NextResponse.json({ error: "Vérifiez le nom, le degré et le titulaire." }, { status: 400 });
      result = await db.from("classes").update({ name: v.name.trim(), level: v.level, teacher: v.teacher.trim() }).eq("id", id).select("id").maybeSingle();
    }
    if (action === "deleteClass") {
      if (!isValidId(id)) return NextResponse.json({ error: "Classe invalide." }, { status: 400 });
      const { count, error: countError } = await db.from("students").select("id", { count: "exact", head: true }).eq("class_id", id);
      if (countError) throw countError;
      if (count) return NextResponse.json({ error: "Cette classe contient encore des élèves. Affectez-les à une autre classe avant de la supprimer." }, { status: 409 });
      result = await db.from("classes").delete().eq("id", id).select("id").maybeSingle();
    }
    if (action === "addStudent") {
      if (!isValidStudent(v, false)) return NextResponse.json({ error: "Renseignez le nom, le sexe, la classe, le parent, le téléphone et un e-mail valide." }, { status: 400 });
      const guardianEmail = v.guardianEmail.trim().toLowerCase();
      const { data: c, error: classError } = await resolveStudentClass(db, v);
      if (classError) return NextResponse.json({ error: "Impossible de vérifier la classe. Actualisez la page et réessayez." }, { status: 500 });
      if (!c) return NextResponse.json({ error: "La classe sélectionnée n’existe plus. Actualisez la liste des classes." }, { status: 400 });
      const created = await db.from("students")
        .insert({ full_name: v.name.trim(), gender: v.gender, guardian_name: v.guardian.trim(), guardian_phone: v.phone.trim(), guardian_email: guardianEmail, class_id: c.id })
        .select("id,full_name,guardian_name,registration_number").single();
      result = created;
      if (created.data && !created.error) {
        const student = created.data;
        try {
          await sendGloryHouseEmail({
            to: guardianEmail,
            subject: "Confirmation d’inscription à Glory House",
            title: "Inscription confirmée",
            paragraphs: [
              student.guardian_name ? `Bonjour ${student.guardian_name},` : "Bonjour,",
              `Nous confirmons l’inscription de ${student.full_name} dans la classe ${c.name} au Complexe scolaire Glory House.`,
              `Matricule de l’élève : ${student.registration_number ?? student.id}.`
            ],
            idempotencyKey: `student-registration/${student.id}`
          });
        } catch {
          warning = "Élève enregistré. L’envoi de la confirmation par e-mail n’a pas pu être confirmé.";
        }
      }
    }
    if (action === "updateStudent") {
      if (!isValidId(id) || !isValidStudent(v, true)) return NextResponse.json({ error: "Vérifiez les informations de l’élève et l’adresse e-mail du parent." }, { status: 400 });
      const { data: c, error: classError } = await resolveStudentClass(db, v);
      if (classError) return NextResponse.json({ error: "Impossible de vérifier la classe. Actualisez la page et réessayez." }, { status: 500 });
      if (!c) return NextResponse.json({ error: "La classe sélectionnée n’existe plus. Actualisez la liste des classes." }, { status: 400 });
      if (!isValidRegistrationNumber(v.registrationNumber) || !isValidDate(v.enrolledAt)) return NextResponse.json({ error: "Vérifiez le matricule et la date d’inscription." }, { status: 400 });
      result = await db.from("students").update({ full_name: v.name.trim(), registration_number: v.registrationNumber.trim().toUpperCase(), enrolled_at: v.enrolledAt, gender: v.gender, class_id: c.id, guardian_name: v.guardian.trim(), guardian_phone: v.phone.trim(), guardian_email: v.guardianEmail.trim().toLowerCase(), status: v.status }).eq("id", id).select("id").maybeSingle();
    }
    if (action === "addRequest") {
      if (v.amount != null && (!Number.isFinite(v.amount) || v.amount < 0.01)) return NextResponse.json({ error: "Le montant doit être supérieur à zéro." }, { status: 400 });
      if (v.amount != null && !isCurrency(v.currency)) return NextResponse.json({ error: "Sélectionnez USD ou CDF." }, { status: 400 });
      result = await db.from("school_requests").insert({ subject: v.subject, details: v.details, category: v.category, amount: v.amount ?? null, currency: v.amount == null ? null : v.currency, requested_by: user.id, status: "pending_admin" });
    }
    if (action === "addTransaction" && (!isCurrency(v.currency) || !Number.isFinite(v.amount) || v.amount < 0.01)) {
      return NextResponse.json({ error: "Saisissez un montant valide et sélectionnez USD ou CDF." }, { status: 400 });
    }
    if (action === "addTransaction" && v.category === "Paiement élève") {
      if (v.currency !== "USD") return NextResponse.json({ error: "Les frais scolaires sont enregistrés en dollars (USD)." }, { status: 400 });
      if (!isValidId(v.studentId) || v.kind !== "income" || typeof v.label !== "string") return NextResponse.json({ error: "Sélectionnez un élève et renseignez un libellé valide." }, { status: 400 });
      result = await db.rpc("record_student_fee_payment", { p_student_id: v.studentId, p_amount: v.amount, p_label: v.label, p_created_by: user.id });
    } else if (action === "addTransaction") {
      result = await db.from("financial_transactions").insert({ label: v.label, category: v.category, amount: v.amount, currency: v.currency, kind: v.kind, created_by: user.id, status: v.kind === "income" ? "approved" : "pending" });
    }
    if (action === "decideRequest" || action === "decideTransaction") {
      if (typeof approved !== "boolean") return NextResponse.json({ error: "Décision invalide." }, { status: 400 });
      let query = db.from(action === "decideRequest" ? "school_requests" : "financial_transactions").update({ status: approved ? "approved" : "rejected", validated_by: user.id, validated_at: new Date().toISOString() }).eq("id", id).eq("status", action === "decideRequest" ? "pending_admin" : "pending");
      if (action === "decideTransaction") query = query.eq("kind", "expense");
      result = await query.select("id");
    }
    if (result?.error) {
      console.error("Store mutation rejected", { action, code: result.error.code, message: result.error.message });
      const errorMessage = result.error.code === "23505" && action === "updateStudent" ? "Ce matricule est déjà utilisé par un autre élève."
        : result.error.code === "23505" && action === "addStudent" ? "Le matricule généré existe déjà. Réessayez l’inscription."
        : result.error.code === "42501" ? "Votre rôle ne permet pas cette opération."
        : result.error.code === "42P01" || result.error.code === "42703" ? "La base de données n’est pas à jour. Appliquez les migrations de l’application."
        : result.error.message.includes("solde disponible") ? "Le montant demandé dépasse le solde disponible dans cette devise."
        : result.error.message.includes("devise à renseigner") ? "Renseignez la devise de cette écriture historique avant de l’approuver."
        : result.error.message.includes("solde restant des frais") ? "Le paiement dépasse le solde restant des frais scolaires de cet élève."
        : result.error.message.includes("Échéancier") ? "Aucun échéancier de frais n’est configuré pour cet élève."
        : result.error.code === "23514" ? "Une valeur de l’élève ne respecte pas le format attendu. Vérifiez le matricule et le sexe."
        : "Enregistrement refusé. Vérifiez les informations saisies et réessayez.";
      return NextResponse.json({ error: errorMessage }, { status: result.error.code === "42501" ? 403 : 400 });
    }
    if (["updateClass", "deleteClass", "updateStudent"].includes(action) && !result?.data) return NextResponse.json({ error: "Enregistrement introuvable. Actualisez la page." }, { status: 404 });
    if (!result || (Array.isArray(result.data) && !result.data.length)) return NextResponse.json({ error: "Cette opération a déjà été traitée ou n’est plus en attente. Actualisez la page." }, { status: 409 });
    return NextResponse.json({ ok: true, warning });
  } catch (error) {
    console.error("Store mutation failed", error instanceof Error ? error.message : "Unexpected error");
    return NextResponse.json({ error: "Une erreur serveur a interrompu l’opération. Réessayez." }, { status: 500 });
  }
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

function isValidClass(value: any): value is { name: string; level: string; teacher: string } {
  return !!value && typeof value.name === "string" && value.name.trim().length > 0 && value.name.trim().length <= 100
    && classLevels.some(level => level === value.level)
    && typeof value.teacher === "string" && value.teacher.trim().length > 0 && value.teacher.trim().length <= 150;
}

function isValidStudent(value: any, includeStatus: boolean): boolean {
  return !!value && typeof value.name === "string" && value.name.trim().length > 0 && value.name.trim().length <= 150
    && (value.gender === "F" || value.gender === "M")
    && (isValidId(value.classId) || (typeof value.className === "string" && value.className.trim().length > 0 && value.className.trim().length <= 100))
    && typeof value.guardian === "string" && value.guardian.trim().length > 0 && value.guardian.trim().length <= 150
    && typeof value.phone === "string" && value.phone.trim().length > 0 && value.phone.trim().length <= 40
    && isEmail(typeof value.guardianEmail === "string" ? value.guardianEmail.trim() : "")
    && (!includeStatus || studentStatuses.some(status => status === value.status));
}

async function resolveStudentClass(db: Awaited<ReturnType<typeof createServerSupabaseClient>>, value: any) {
  if (isValidId(value.classId)) {
    const byId = await db.from("classes").select("id,name").eq("id", value.classId).maybeSingle();
    if (byId.error || byId.data) return byId;
  }
  if (typeof value.className !== "string" || !value.className.trim()) return { data: null, error: null };
  const { data, error } = await db.from("classes").select("id,name");
  if (error) return { data: null, error };
  const matches = (data ?? []).filter(schoolClass => schoolClass.name.trim() === value.className.trim());
  return { data: matches.length === 1 ? matches[0] : null, error: null };
}

function isValidRegistrationNumber(value: unknown): value is string {
  return typeof value === "string" && /^[A-F0-9]{8}$/.test(value.trim().toUpperCase())
    && /[A-F]/.test(value.trim().toUpperCase()) && /[0-9]/.test(value.trim());
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
