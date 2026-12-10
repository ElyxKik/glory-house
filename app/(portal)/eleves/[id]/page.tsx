"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/app/providers";
import { Field, money, PageIntro, Status } from "@/components/ui";
import { studentStatuses, type Currency, type StudentStatus } from "@/lib/types";

type Payment = {
  id: string;
  label: string;
  amount: number;
  currency: Currency | null;
  date: string;
  status: string;
};

type StudentDetails = {
  id: string;
  registrationNumber: string | null;
  name: string;
  gender: "F" | "M" | null;
  className?: string;
  level?: string;
  registeredAt: string;
  guardian?: string | null;
  guardianEmail?: string | null;
  phone?: string | null;
  status: StudentStatus;
  payments: Payment[] | null;
};

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role } = useStore();
  return <StudentDetail key={id} id={id} finance={role === "finance"}/>;
}

function StudentDetail({ id, finance }: { id: string; finance: boolean }) {
  const [student, setStudent] = useState<StudentDetails | null>(null);
  const [status, setStatus] = useState<StudentStatus>("Actif");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const endpoint = `/api/students/${encodeURIComponent(id)}`;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setStudent(data);
        setStatus(data.status);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Chargement impossible.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint]);

  async function changeStatus(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!student || saving || status === student.status) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setStudent(current => current && { ...current, status: data.status });
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  const back = finance ? "/finance/paiements" : "/direction/eleves";
  const backLabel = finance ? "Retour aux paiements" : "Retour aux élèves";
  if (!student) return error ? <><p role="alert">{error}</p><Link href={back}>{backLabel}</Link></> : <p role="status">Chargement de la fiche élève…</p>;

  return <>
    <PageIntro title={student.name} text={`Matricule ${student.registrationNumber ?? student.id}`} action={<Link className="btn ghost" href={back}>{backLabel}</Link>}/>
    <section className="app-card">
      <div className="card-head"><h2>Informations de l’élève</h2><Status value={student.status}/></div>
      <div className="request-preview">
        <dl>
          <div><dt>Classe</dt><dd>{student.className || "Sans classe"}</dd></div>
          <div><dt>Degré</dt><dd>{student.level || "Non renseigné"}</dd></div>
          <div><dt>Sexe</dt><dd>{student.gender === "F" ? "Féminin" : student.gender === "M" ? "Masculin" : "Non renseigné"}</dd></div>
          <div><dt>Date d’inscription</dt><dd>{student.registeredAt}</dd></div>
          {!finance && <>
            <div><dt>Parents / tuteur</dt><dd>{student.guardian || "Non renseigné"}</dd></div>
            <div><dt>E-mail du parent ou tuteur</dt><dd>{student.guardianEmail || "Non renseigné"}</dd></div>
            <div><dt>Téléphone</dt><dd>{student.phone || "Non renseigné"}</dd></div>
          </>}
        </dl>
      </div>
      {!finance && <form className="app-form" onSubmit={changeStatus}>
        <Field label="Statut de l’élève">
          <select value={status} disabled={saving} onChange={event => { setStatus(event.target.value as StudentStatus); setSaved(false); }}>
            {studentStatuses.map(option => <option key={option}>{option}</option>)}
          </select>
        </Field>
        <div className="form-actions"><button className="btn primary" aria-busy={saving} disabled={saving || status === student.status}>{saving ? "Enregistrement…" : "Enregistrer le statut"}</button></div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Statut mis à jour.</p>}
      </form>}
    </section>
    <section className="app-card table-card">
      <div className="card-head"><h2>Historique des paiements</h2></div>
      {student.payments === null ? <p className="empty-state">Historique accessible à la Finance et à l’administration principale.</p>
        : student.payments.length === 0 ? <p className="empty-state">Aucun paiement associé à cet élève.</p>
        : <div className="responsive-table"><table>
          <thead><tr><th>DATE</th><th>LIBELLÉ</th><th>MONTANT</th><th>STATUT</th></tr></thead>
          <tbody>{student.payments.map(payment => {
            const marker = ` [${student.id}] — `;
            const markerIndex = payment.label.indexOf(marker);
            return <tr key={payment.id}>
              <td>{payment.date}</td>
              <td>{markerIndex === -1 ? payment.label : payment.label.slice(markerIndex + marker.length)}</td>
              <td>{money(payment.amount, payment.currency)}</td>
              <td><Status value={payment.status}/></td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>
  </>;
}
