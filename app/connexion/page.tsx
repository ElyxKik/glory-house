"use client";

import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const loadingRef = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingRef.current) return;
    const form = new FormData(event.currentTarget);
    const body = verifying ? { action: "verify", otp: form.get("otp") } : { email, password: form.get("password") };
    loadingRef.current = true;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Connexion impossible.");
      if (result.verificationRequired) {
        setVerifying(true);
      } else {
        router.replace("/dashboard");
        router.refresh();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Connexion impossible.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  return <main className="login-page">
    <section className="login-brand"><div className="big-logo">G</div><h1>Glory House</h1><p>Gérez votre établissement avec clarté, sécurité et efficacité.</p><blockquote>« Une école bien organisée offre à chaque enfant les meilleures chances de réussir. »</blockquote></section>
    <section className="login-form">
      <form onSubmit={submit}>
        <span className="mobile-logo">G</span><p>ESPACE SÉCURISÉ</p>
        <h2>{verifying ? "Vérifiez votre connexion" : "Connectez-vous"}</h2>
        {verifying ? <>
          <small role="status">Un code a été envoyé à {email}.</small>
          <label>Code de connexion<div><Lock/><input name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} autoFocus required onChange={event => { event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 6); }}/></div></label>
        </> : <>
          <small>Utilisez votre adresse e-mail professionnelle.</small>
          <label>Adresse e-mail<div><Mail/><input name="email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required/></div></label>
          <label>Mot de passe<div><Lock/><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required/><button type="button" aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff/> : <Eye/>}</button></div></label>
        </>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <button className="login-submit" aria-busy={loading} disabled={loading}>{loading ? "Un instant…" : verifying ? "Vérifier le code" : "Se connecter"}</button>
        {verifying
          ? <button type="button" className="btn ghost" disabled={loading} onClick={() => { setVerifying(false); setError(""); }}>Recommencer la connexion</button>
          : <Link href="/nouveau-mot-de-passe">Mot de passe oublié ?</Link>}
      </form>
    </section>
  </main>;
}
