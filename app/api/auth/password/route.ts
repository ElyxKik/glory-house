import { NextResponse } from "next/server";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { isEmail, sendPasswordRecoveryCodeEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createIsolatedAuthClient } from "@/lib/supabase/isolated";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const body = await request.json().catch(() => null);
  try {
    const db = createIsolatedAuthClient();
    const admin = createAdminClient();
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (body?.action === "request") {
      if (!isEmail(email)) return NextResponse.json({ error: "Saisissez une adresse e-mail valide." }, { status: 400 });
      if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: "Envoi des codes indisponible." }, { status: 503 });
      const { data: account, error: accountError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (accountError) return NextResponse.json({ error: "Service indisponible. Réessayez." }, { status: 503 });
      const user = account.users.find(candidate => candidate.email?.toLowerCase() === email);
      if (user) {
        const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
        const secret = process.env.AUTH_OTP_SECRET;
        if (!secret || secret.length < 32) return NextResponse.json({ error: "Service indisponible. Réessayez." }, { status: 503 });
        const code_hash = createHash("sha256").update(`${secret}:${email}:${code}`).digest("hex");
        const { error } = await admin.from("password_recovery_otp_challenges").upsert({
          email, user_id: user.id, code_hash,
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0
        });
        if (error) return NextResponse.json({ error: "Service indisponible. Réessayez." }, { status: 503 });
        try {
          await sendPasswordRecoveryCodeEmail(email, code);
        } catch {
          await admin.from("password_recovery_otp_challenges").delete().eq("email", email);
          return NextResponse.json({ error: "Impossible d’envoyer le code. Patientez avant de réessayer." }, { status: 503 });
        }
      }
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

    if (invite) {
      const { error: verificationError } = await db.auth.verifyOtp({ token_hash: body.tokenHash, type: "invite" });
      if (verificationError) return NextResponse.json({ error: "Lien ou code invalide ou expiré." }, { status: verificationError.status === 429 ? 429 : 400 });
    } else {
      const { data: challenge, error } = await admin.from("password_recovery_otp_challenges")
        .select("user_id,code_hash,expires_at,attempts").eq("email", email).maybeSingle();
      if (error) return NextResponse.json({ error: "Vérification indisponible." }, { status: 503 });
      if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now() || challenge.attempts >= 5) {
        await admin.from("password_recovery_otp_challenges").delete().eq("email", email);
        return NextResponse.json({ error: "Code invalide ou expiré. Demandez un nouveau code." }, { status: 400 });
      }
      const secret = process.env.AUTH_OTP_SECRET;
      if (!secret || secret.length < 32) return NextResponse.json({ error: "Service indisponible. Réessayez." }, { status: 503 });
      const expected = Buffer.from(challenge.code_hash, "hex");
      const supplied = Buffer.from(createHash("sha256").update(`${secret}:${email}:${body.otp}`).digest("hex"), "hex");
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
        const attempts = challenge.attempts + 1;
        if (attempts >= 5) await admin.from("password_recovery_otp_challenges").delete().eq("email", email);
        else await admin.from("password_recovery_otp_challenges").update({ attempts }).eq("email", email);
        return NextResponse.json({ error: attempts >= 5 ? "Trop de tentatives. Demandez un nouveau code." : "Code incorrect." }, { status: 400 });
      }
      const { error: updateError } = await admin.auth.admin.updateUserById(challenge.user_id, { password: body.password });
      if (updateError) return NextResponse.json({ error: "Mot de passe refusé. Choisissez un mot de passe suffisamment fort." }, { status: 400 });
      await admin.from("password_recovery_otp_challenges").delete().eq("email", email);
      return NextResponse.json({ ok: true });
    }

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
