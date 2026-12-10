"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field, Modal, PageIntro, useModal } from "@/components/ui";
import type { Role, StaffUser } from "@/lib/types";

const names: Record<Role, string> = { principal_admin: "Admin principale", finance: "Finance", direction: "Direction" };

export default function Users() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [selected, setSelected] = useState<StaffUser | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const busyRef = useRef(false);
  const modal = useModal();

  async function load() {
    const response = await fetch("/api/users", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setUsers(result.users);
    setCurrentUserId(result.currentUserId);
  }

  useEffect(() => { load().catch(error => setError(error.message)); }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.get("name"), email: data.get("email"), role: data.get("role") })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      modal.hide();
      setMessage("Compte créé. L’invitation a été envoyée par e-mail.");
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Service indisponible.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function removeUser() {
    if (!selected || busyRef.current) return;
    const id = selected.id;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });
      const result = await response.json();
      if (result.archived) {
        setUsers(current => current.map(user => user.id === id ? { ...user, active: false, email: "" } : user));
        setSelected(current => current ? { ...current, active: false, email: "" } : current);
      }
      if (!response.ok) throw new Error(result.error);
      setUsers(current => current.filter(user => user.id !== id));
      setSelected(null);
      setMessage("Compte supprimé.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Impossible de terminer la suppression.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const visible = users.filter(user => (!filterRole || user.role === filterRole) &&
    (user.name + " " + user.email).toLowerCase().includes(query.toLowerCase()));

  return <>
    <PageIntro title="Utilisateurs & accès" text="Invitez les utilisateurs, attribuez leurs rôles et gérez leurs accès."
      action={currentUserId && <button className="btn primary" onClick={() => { setError(""); modal.show(); }}><Plus/>Nouvel utilisateur</button>}/>
    {message && <p role="status">{message}</p>}
    {error && !modal.open && !selected && <p role="alert">{error}</p>}
    <div className="table-tools">
      <input aria-label="Rechercher un utilisateur" placeholder="Nom ou e-mail..." value={query} onChange={event => setQuery(event.target.value)}/>
      <select aria-label="Rôle" value={filterRole} onChange={event => setFilterRole(event.target.value)}>
        <option value="">Tous les rôles</option>
        {Object.entries(names).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
      </select>
    </div>
    <section className="user-grid">
      {visible.map(user => <article className="app-card user-card" key={user.id}>
        <div className="user-avatar">{user.name.slice(0, 2)}</div>
        <div><h3>{user.name}</h3><p>{user.active ? user.email : "Accès révoqué · suppression à terminer"}</p><span className={`role-chip ${user.role}`}>{names[user.role]}</span></div>
        {user.id !== currentUserId && <button type="button" className="btn ghost user-delete user-card-actions"
          aria-label={`Supprimer le compte de ${user.name}`} onClick={() => { setError(""); setSelected(user); }}><Trash2 size={16}/></button>}
      </article>)}
    </section>
    {modal.open && <Modal title="Créer un utilisateur" text="L’utilisateur recevra un lien pour définir son mot de passe." onClose={() => { if (!busy) modal.hide(); }}>
      <form className="app-form" onSubmit={submit}>
        <Field label="Nom complet"><input name="name" maxLength={150} required/></Field>
        <Field label="Adresse e-mail"><input name="email" type="email" maxLength={254} required/></Field>
        <Field label="Rôle"><select name="role" defaultValue="direction">
          {Object.entries(names).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
        </select></Field>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={modal.hide}>Annuler</button>
          <button className="btn primary" aria-busy={busy} disabled={busy}>{busy ? "Création…" : "Créer le compte"}</button>
        </div>
      </form>
    </Modal>}
    {selected && <Modal title={selected.active ? "Supprimer le compte" : "Terminer la suppression"}
      text={`${selected.name} perd l’accès au portail. Les opérations et demandes déjà enregistrées gardent leur auteur.`}
      onClose={() => { if (!busy) { setSelected(null); setError(""); } }}>
      {error && <p role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setSelected(null); setError(""); }}>Annuler</button>
        <button type="button" className="btn user-delete-confirm" aria-busy={busy} disabled={busy} onClick={removeUser}>
          {busy ? "Suppression…" : "Supprimer le compte"}
        </button>
      </div>
    </Modal>}
  </>;
}
