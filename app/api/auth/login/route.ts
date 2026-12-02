import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isEmail } from "@/lib/email";
import { sameOrigin } from "@/lib/same-origin";
import { createIsolatedAuthClient } from "@/lib/supabase/isolated";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const challengeName = "gh_login_challenge";
const challengeSeconds = 600;

function signature(payload: string) {
  const secret = process.env.AUTH_OTP_SECRET;
  if (!secret || secret.length < 32) throw new Error("Configuration OTP manquante.");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function verifiedEmail(challenge: string) {
  const [payload, mac, extra] = challenge.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(signature(payload));
  const supplied = Buffer.from(mac);
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) return null;
  const { email, expiresAt } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  return isEmail(email) && expiresAt > Date.now() ? email : null;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  const body = await request.json().catch(() => null);
  try {
    const jar = await cookies();
    if (body?.action === "verify") {
      const email = verifiedEmail(jar.get(challengeName)?.value ?? "");
      if (!email) return NextResponse.json({ error: "La vérification a expiré. Recommencez la connexion." }, { status: 400 });
      if (typeof body.otp !== "string" || !/^\d{6}$/.test(body.otp)) {
        return NextResponse.json({ error: "Saisissez le code à six chiffres." }, { status: 400 });
      }
      const db = await createServerSupabaseClient();
      const { error } = await db.auth.verifyOtp({ email, token: body.otp, type: "email" });
      if (error) return NextResponse.json({ error: "Code invalide ou expiré. Réessayez ou recommencez la connexion." }, { status: error.status === 429 ? 429 : 401 });
      jar.delete(challengeName);
      return NextResponse.json({ ok: true });
    }

    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!isEmail(email) || typeof body?.password !== "string" || body.password.length > 128) {
      return NextResponse.json({ error: "E-mail et mot de passe requis." }, { status: 400 });
    }
    const payload = Buffer.from(JSON.stringify({ email, expiresAt: Date.now() + challengeSeconds * 1000 })).toString("base64url");
    const challenge = `${payload}.${signature(payload)}`;
    const auth = createIsolatedAuthClient();
    const { data, error } = await auth.auth.signInWithPassword({ email, password: body.password });
    if (error || !data.user) return NextResponse.json({ error: "Identifiants incorrects ou connexion temporairement indisponible." }, { status: error?.status === 429 ? 429 : 401 });
    const { data: profile } = await auth.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    await auth.auth.signOut({ scope: "local" });
    if (!profile || !["principal_admin", "direction", "finance"].includes(profile.role)) {
      return NextResponse.json({ error: "Ce compte ne dispose pas d’un accès au portail." }, { status: 403 });
    }
    const { error: otpError } = await auth.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (otpError) return NextResponse.json({ error: "Impossible d’envoyer le code. Patientez avant de réessayer." }, { status: otpError.status === 429 ? 429 : 503 });
    jar.set(challengeName, challenge, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: challengeSeconds });
    return NextResponse.json({ verificationRequired: true });
  } catch {
    return NextResponse.json({ error: "Connexion indisponible. Réessayez." }, { status: 503 });
  }
}
