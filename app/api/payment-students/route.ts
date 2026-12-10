import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
export async function GET(request: Request) {
  const db = await createServerSupabaseClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).single();
  if (!["finance", "principal_admin"].includes(profile?.role)) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 150).replace(/[%_\\]/g, "");
  const students = createAdminClient().from("students").select("id,registration_number,full_name,classes!students_class_id_fkey(name)");
  const registrationNumber = query.toUpperCase();
  const isRegistrationNumber = /^[A-F0-9]{8}$/.test(registrationNumber) && /[A-F]/.test(registrationNumber);
  const filtered = isRegistrationNumber
    ? students.eq("registration_number", registrationNumber)
    : students.ilike("full_name", `%${query}%`);
  const { data, error } = await filtered.order("full_name").limit(30);
  if (error) return NextResponse.json({ error: "Chargement impossible." }, { status: 500 });
  return NextResponse.json({ students: data }, { headers: { "Cache-Control": "no-store" } });
}
