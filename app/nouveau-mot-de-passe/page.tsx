"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export default function NewPassword() {
  const [invitation, setInvitation] = useState("");
  const [email, setEmail] = useState("");
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const token = hash.get("invitation");
    if (token) {
      setInvitation(token);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    const form = new FormData(event.currentTarget);
    const requestCode = !invitation && !requested;
    const password = form.get("password");
    if (!requestCode && password !== form.get("confirmation")) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }

    const body = requestCode
      ? { action: "request", email }
      : invitation ? { action: "invite", tokenHash: invitation, password }
      : { action: "reset", email, otp: form.get("otp"), password };
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (requestCode) setRequested(true);
      else setDone(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Service indisponible.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return <main className="login-page">
    <section className="login-brand"><div className="big-logo">G</div><h1>Glory House</h1><p>Sécurisez l’accès à votre compte.</p></section>
    <section className="login-form">
      <form onSubmit={submit}>
        <h2>{invitation ? "Définir votre mot de passe" : "Réinitialiser votre mot de passe"}</h2>
        {done ? <p role="status">Votre mot de passe a été enregistré.</p> : <>
          {!invitation && !requested && <label>Adresse e-mail<div><input name="email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required/></div></label>}
          {requested && <>
            <small role="status">Si un compte correspond à {email}, vous recevrez un code par e-mail.</small>
            <label>Code de réinitialisation<div><input name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></div></label>
          </>}
          {(invitation || requested) && <>
            <label>Nouveau mot de passe<div><input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></div></label>
            <label>Confirmer le mot de passe<div><input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></div></label>
          </>}
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="login-submit" aria-busy={busy} disabled={busy}>{busy ? "Un instant…" : invitation || requested ? "Enregistrer le mot de passe" : "Envoyer un code"}</button>
          {requested && <button type="button" className="btn ghost" disabled={busy} onClick={() => { setRequested(false); setError(""); }}>Demander un autre code</button>}
        </>}
        <Link href="/connexion">{done ? "Se connecter" : "Retour à la connexion"}</Link>
      </form>
    </section>
  </main>;
}
