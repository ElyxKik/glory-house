import { isEmail, portalUrl, sendGloryHouseEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function authorized() {
  const client = await createServerSupabaseClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return false;
  const { data } = await client.from("profiles").select("role").eq("id", user.id).single();
  return data?.role === "principal_admin";
}
export async function GET() {
  try {
    if (!await authorized()) return NextResponse.json({ error: "Accès réservé aux administrateurs principaux." }, { status: 403 });
    const admin = createAdminClient();
    const { data: profiles, error } = await admin.from("profiles").select("id,full_name,role").order("created_at", { ascending: false });
    if (error) throw error;
    const users = [];
    for (const profile of profiles ?? []) {
      const { data, error: authError } = await admin.auth.admin.getUserById(profile.id);
      if (authError) throw authError;
      users.push({ id: profile.id, name: profile.full_name, email: data.user.email ?? "", role: profile.role });
    }
    return NextResponse.json({ users }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Chargement impossible." }, { status: 500 }); }
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
  try {
    if (!await authorized()) return NextResponse.json({ error: "Accès réservé aux administrateurs principaux." }, { status: 403 });
    const { name, email, role } = await request.json();
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (typeof name !== "string" || !name.trim() || name.length > 150 || !isEmail(address) || !["principal_admin", "direction", "finance"].includes(role)) return NextResponse.json({ error: "Vérifiez le nom, l’e-mail et le rôle." }, { status: 400 });
    const admin = createAdminClient();
    const activationUrl = portalUrl("/nouveau-mot-de-passe");
    if (!process.env.RESEND_API_KEY) throw new Error("Configuration Resend manquante.");
    const { data, error } = await admin.auth.admin.generateLink({
      type: "invite",
      email: address,
      options: { data: { full_name: name.trim() } }
    });
    if (error) return NextResponse.json({ error: "Création du compte refusée. Vérifiez que l’adresse est disponible." }, { status: 400 });
    const { error: profileError } = await admin.from("profiles").insert({ id: data.user.id, full_name: name.trim(), role });
    if (profileError) {
      const { error: rollbackError } = await admin.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: rollbackError ? "Profil non créé. Un compte Auth incomplet reste à vérifier dans Supabase." : "Profil non créé. Création annulée." }, { status: 500 });
    }
    activationUrl.hash = new URLSearchParams({ invitation: data.properties.hashed_token }).toString();
    try {
      await sendGloryHouseEmail({
        to: address,
        subject: "Votre invitation à Glory House",
        title: "Activez votre compte",
        paragraphs: [`Bonjour ${name.trim()},`, "L’administration de Glory House vous invite à accéder au portail. Utilisez ce lien pour définir votre mot de passe."],
        action: { label: "Définir mon mot de passe", url: activationUrl },
        idempotencyKey: `staff-invitation/${data.user.id}`
      });
    } catch {
      const { error: rollbackError } = await admin.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: rollbackError
        ? "Invitation indisponible. Le compte créé nécessite une vérification dans Supabase."
        : "L’invitation n’a pas pu être envoyée. La création a été annulée." }, { status: 503 });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch { return NextResponse.json({ error: "Service indisponible." }, { status: 500 }); }
}
