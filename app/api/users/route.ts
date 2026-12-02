import { isEmail, portalUrl, sendGloryHouseEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function getAdministrator() {
  const client = await createServerSupabaseClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const { data } = await client.from("profiles").select("role").eq("id", user.id).single();
  return data?.role === "principal_admin" ? { client, user } : null;
}
export async function GET() {
  try {
    const administrator = await getAdministrator();
    if (!administrator) return NextResponse.json({ error: "Accès réservé aux administrateurs principaux." }, { status: 403 });
    const admin = createAdminClient();
    const { data: profiles, error } = await admin.from("profiles")
      .select("id,full_name,role,archived_at").is("auth_removed_at", null).order("created_at", { ascending: false });
    if (error) throw error;
    const users = [];
    for (const profile of profiles ?? []) {
      let email = "";
      if (!profile.archived_at) {
        const { data, error: authError } = await admin.auth.admin.getUserById(profile.id);
        if (authError) throw authError;
        email = data.user.email ?? "";
      }
      users.push({ id: profile.id, name: profile.full_name, email, role: profile.role, active: !profile.archived_at });
    }
    return NextResponse.json({ users, currentUserId: administrator.user.id }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Chargement impossible." }, { status: 500 }); }
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
  try {
    if (!await getAdministrator()) return NextResponse.json({ error: "Accès réservé aux administrateurs principaux." }, { status: 403 });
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
        secondaryAction: { label: "Ouvrir le tableau de bord", url: portalUrl("/dashboard") },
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

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
  try {
    const administrator = await getAdministrator();
    if (!administrator) return NextResponse.json({ error: "Accès réservé aux administrateurs principaux." }, { status: 403 });
    const body = await request.json().catch(() => null);
    const id: unknown = body?.id;
    if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
      return NextResponse.json({ error: "Utilisateur invalide." }, { status: 400 });
    }
    if (id.toLowerCase() === administrator.user.id) {
      return NextResponse.json({ error: "Vous ne pouvez pas supprimer votre propre compte." }, { status: 403 });
    }

    const { data: archived, error } = await administrator.client.rpc("archive_staff_account", { target_id: id });
    if (error?.code === "42501") return NextResponse.json({ error: "Suppression non autorisée." }, { status: 403 });
    if (error) throw error;
    if (!archived) return NextResponse.json({ ok: true });

    const admin = createAdminClient();
    const { error: authError } = await admin.auth.admin.deleteUser(id, true);
    if (authError && authError.status !== 404) {
      return NextResponse.json({ error: "Accès révoqué. Réessayez pour terminer la suppression du compte.", archived: true }, { status: 503 });
    }

    const { error: completionError } = await admin.from("profiles").update({ auth_removed_at: new Date().toISOString() }).eq("id", id);
    if (completionError) {
      return NextResponse.json({ error: "Accès révoqué. Réessayez pour terminer la suppression du compte.", archived: true }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Impossible de terminer la suppression. Réessayez." }, { status: 500 });
  }
}
