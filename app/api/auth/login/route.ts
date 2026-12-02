import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isEmail, sendLoginCodeEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createIsolatedAuthClient } from "@/lib/supabase/isolated";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const challengeCookie = "gh_login_challenge";
const challengeSeconds = 600;

function hashCode(email: string, code: string) {
  const secret = process.env.AUTH_OTP_SECRET;
  if (!secret || secret.length < 32) throw new Error("Configuration OTP manquante.");
  return createHash("sha256").update(`${secret}:${email}:${code}`).digest("hex");
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const body = await request.json().catch(() => null);
  try {
    const jar = await cookies();
    const admin = createAdminClient();

    if (body?.action === "verify") {
      const email = jar.get(challengeCookie)?.value ?? "";
      if (!isEmail(email)) return NextResponse.json({ error: "La vérification a expiré. Recommencez la connexion." }, { status: 400 });
      if (typeof body.otp !== "string" || !/^\d{6}$/.test(body.otp)) {
        return NextResponse.json({ error: "Saisissez le code à six chiffres." }, { status: 400 });
      }

      const { data: challenge, error } = await admin.from("login_otp_challenges")
        .select("user_id,code_hash,expires_at,attempts").eq("email", email).maybeSingle();
      if (error) return NextResponse.json({ error: "Vérification indisponible." }, { status: 503 });
      if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now() || challenge.attempts >= 5) {
        await admin.from("login_otp_challenges").delete().eq("email", email);
        jar.delete(challengeCookie);
        return NextResponse.json({ error: "Code invalide ou expiré. Recommencez la connexion." }, { status: 401 });
      }

      const expected = Buffer.from(challenge.code_hash, "hex");
      const supplied = Buffer.from(hashCode(email, body.otp), "hex");
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
        const attempts = challenge.attempts + 1;
        if (attempts >= 5) {
          await admin.from("login_otp_challenges").delete().eq("email", email);
          jar.delete(challengeCookie);
        } else await admin.from("login_otp_challenges").update({ attempts }).eq("email", email);
        return NextResponse.json({ error: attempts >= 5 ? "Trop de tentatives. Recommencez la connexion." : "Code incorrect." }, { status: 401 });
      }

      const { data: userResult, error: userError } = await admin.auth.admin.getUserById(challenge.user_id);
      if (userError || !userResult.user || userResult.user.email?.toLowerCase() !== email) {
        return NextResponse.json({ error: "Compte introuvable. Recommencez la connexion." }, { status: 401 });
      }
      const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (linkError || !link.properties?.hashed_token) return NextResponse.json({ error: "Impossible d’ouvrir la session. Réessayez." }, { status: 503 });

      const isolated = createIsolatedAuthClient();
      const { data: session, error: sessionError } = await isolated.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
      if (sessionError || !session.session) return NextResponse.json({ error: "Impossible d’ouvrir la session. Réessayez." }, { status: 503 });
      const db = await createServerSupabaseClient();
      const { error: setSessionError } = await db.auth.setSession({
        access_token: session.session.access_token,
        refresh_token: session.session.refresh_token
      });
      if (setSessionError) return NextResponse.json({ error: "Impossible d’ouvrir la session. Réessayez." }, { status: 503 });
      await admin.from("login_otp_challenges").delete().eq("email", email);
      jar.delete(challengeCookie);
      return NextResponse.json({ ok: true });
    }

    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!isEmail(email) || typeof body?.password !== "string" || body.password.length > 128) {
      return NextResponse.json({ error: "E-mail et mot de passe requis." }, { status: 400 });
    }
    if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: "Envoi des codes indisponible." }, { status: 503 });

    const auth = createIsolatedAuthClient();
    const { data, error } = await auth.auth.signInWithPassword({ email, password: body.password });
    if (error || !data.user) return NextResponse.json({ error: "Identifiants incorrects ou connexion temporairement indisponible." }, { status: error?.status === 429 ? 429 : 401 });
    const { data: profile } = await auth.from("profiles").select("role,archived_at").eq("id", data.user.id).maybeSingle();
    await auth.auth.signOut({ scope: "local" });
    if (!profile || profile.archived_at || !["principal_admin", "direction", "finance"].includes(profile.role)) {
      return NextResponse.json({ error: "Ce compte ne dispose pas d’un accès au portail." }, { status: 403 });
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const { error: challengeError } = await admin.from("login_otp_challenges").upsert({
      email,
      user_id: data.user.id,
      code_hash: hashCode(email, code),
      expires_at: new Date(Date.now() + challengeSeconds * 1000).toISOString(),
      attempts: 0
    });
    if (challengeError) return NextResponse.json({ error: "Impossible de préparer le code. Réessayez." }, { status: 503 });
    try {
      await sendLoginCodeEmail(email, code);
    } catch {
      await admin.from("login_otp_challenges").delete().eq("email", email);
      return NextResponse.json({ error: "Impossible d’envoyer le code. Patientez avant de réessayer." }, { status: 503 });
    }

    jar.set(challengeCookie, email, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: challengeSeconds
    });
    return NextResponse.json({ verificationRequired: true });
  } catch {
    return NextResponse.json({ error: "Connexion indisponible. Réessayez." }, { status: 503 });
  }
}
