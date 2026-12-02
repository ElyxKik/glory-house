import { NextResponse } from "next/server";
import { isEmail, portalUrl } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { createIsolatedAuthClient } from "@/lib/supabase/isolated";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const body = await request.json().catch(() => null);
  try {
    const db = createIsolatedAuthClient();
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (body?.action === "request") {
      if (!isEmail(email)) return NextResponse.json({ error: "Saisissez une adresse e-mail valide." }, { status: 400 });
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: portalUrl("/nouveau-mot-de-passe").href });
      if (error?.status && error.status >= 500) console.error("Password recovery delivery failed", error.status);
      return NextResponse.json({ ok: true });
    }

    if (typeof body?.password !== "string" || body.password.length < 12 || body.password.length > 128) {
      return NextResponse.json({ error: "Utilisez entre 12 et 128 caractères." }, { status: 400 });
    }
    const invite = body.action === "invite";
    if (invite ? typeof body.tokenHash !== "string" || !/^[A-Za-z0-9_-]{20,160}$/.test(body.tokenHash)
      : body.action !== "reset" || !isEmail(email) || typeof body.otp !== "string" || !/^\d{6}$/.test(body.otp)) {
      return NextResponse.json({ error: "Lien ou code incomplet." }, { status: 400 });
    }

    const { error: verificationError } = invite
      ? await db.auth.verifyOtp({ token_hash: body.tokenHash, type: "invite" })
      : await db.auth.verifyOtp({ email, token: body.otp, type: "recovery" });
    if (verificationError) return NextResponse.json({ error: "Lien ou code invalide ou expiré." }, { status: verificationError.status === 429 ? 429 : 400 });

    try {
      const { error } = await db.auth.updateUser({ password: body.password });
      if (error) return NextResponse.json({ error: "Mot de passe refusé. Demandez un nouveau code et choisissez un autre mot de passe." }, { status: 400 });
      return NextResponse.json({ ok: true });
    } finally {
      await db.auth.signOut({ scope: "global" });
    }
  } catch {
    return NextResponse.json({ error: "Service indisponible. Réessayez." }, { status: 503 });
  }
}
