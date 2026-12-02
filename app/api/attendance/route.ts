import { NextResponse } from "next/server";
import { isAttendanceStatus, type AttendanceStudent } from "@/lib/attendance";
import { sameOrigin } from "@/lib/same-origin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "no-store" };

async function getAttendanceClient() {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).single();
  return profile?.role === "direction" || profile?.role === "principal_admin" ? db : null;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const db = await getAttendanceClient();
  if (!db) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const classId = searchParams.get("classId");
  const date = searchParams.get("date");
  if (!isId(classId) || !isDate(date)) {
    return NextResponse.json({ error: "Sélectionnez une classe et une date valides." }, { status: 400 });
  }

  const [schoolClass, roster, records] = await Promise.all([
    db.from("classes").select("id").eq("id", classId).maybeSingle(),
    db.from("students").select("id,full_name").eq("class_id", classId).eq("status", "Actif").lte("enrolled_at", date),
    db.from("class_attendance").select("student_id,status,students(full_name)")
      .eq("class_id", classId).eq("attendance_date", date)
  ]);

  if (schoolClass.error || roster.error || records.error) {
    return NextResponse.json({ error: "Impossible de charger la liste de présence." }, { status: 500 });
  }
  if (!schoolClass.data) return NextResponse.json({ error: "Classe introuvable." }, { status: 404 });

  const students = new Map<string, AttendanceStudent>();
  for (const pupil of roster.data) {
    students.set(pupil.id, { id: pupil.id, name: pupil.full_name, status: null });
  }
  for (const record of records.data) {
    const pupil = record.students as unknown as { full_name: string } | null;
    if (pupil && isAttendanceStatus(record.status)) {
      students.set(record.student_id, { id: record.student_id, name: pupil.full_name, status: record.status });
    }
  }
  const rows = [...students.values()].sort((a, b) => a.name.localeCompare(b.name, "fr-CD"));
  return NextResponse.json({ students: rows }, { headers: noStore });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const db = await getAttendanceClient();
  if (!db) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const date: unknown = body?.date;
  const classId: unknown = body?.classId;
  const marks: unknown = body?.marks;
  if (!isId(classId) || !isDate(date) || !Array.isArray(marks) || !marks.length || marks.length > 1000) {
    return NextResponse.json({ error: "Liste de présence invalide." }, { status: 400 });
  }

  const rows = [];
  const seen = new Set<string>();
  for (const mark of marks) {
    if (!isId(mark?.studentId) || !isAttendanceStatus(mark?.status)) {
      return NextResponse.json({ error: "Statut ou élève invalide." }, { status: 400 });
    }
    const studentId = mark.studentId.toLowerCase();
    if (seen.has(studentId)) return NextResponse.json({ error: "Un élève figure deux fois dans la liste." }, { status: 400 });
    seen.add(studentId);
    rows.push({ class_id: classId, attendance_date: date, student_id: studentId, status: mark.status });
  }

  const { error } = await db.from("class_attendance").upsert(rows, {
    onConflict: "class_id,attendance_date,student_id"
  });
  if (error) {
    if (error.code === "23514" || error.code === "23503") {
      return NextResponse.json({ error: "La classe ou l’affectation d’un élève a changé. Rechargez la liste." }, { status: 409 });
    }
    return NextResponse.json({ error: "Impossible d’enregistrer la liste de présence." }, { status: 500 });
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
