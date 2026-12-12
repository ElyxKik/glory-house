"use client";

import type { Currency } from "@/lib/types";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Eye, ListChecks, Pencil, Plus } from "lucide-react";
import { useStore } from "@/app/providers";
import type { Transaction } from "@/lib/types";
import { ApprovalActions } from "./approval-actions";
import { PaymentLabel } from "./student-name-link";
import { StudentPicker, type PaymentStudent } from "./student-picker";
import { Field, Modal, money, PageIntro, SearchBox, Status, useModal } from "./ui";

type Installment = { number: number; amount: number; paid: number; remaining: number };
type PaymentHistory = { id: string; label: string; amount: number; currency: Currency; status: string; date: string; installments: { number: number; amount: number }[] };
type FeeSchedule = { studentId: string; className: string; level: string; currency: "USD"; installments: Installment[]; history: PaymentHistory[] };

export function TransactionsPage({ mode = "all" }: { mode?: "all" | "payments" | "expenses" }) {
  const { transactions, addTransaction, role, refresh } = useStore();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [studentError, setStudentError] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [selectedStudent, setSelectedStudent] = useState<PaymentStudent | null>(null);
  const [schedule, setSchedule] = useState<FeeSchedule | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [detailPayment, setDetailPayment] = useState<Transaction | null>(null);
  const [detailSchedule, setDetailSchedule] = useState<FeeSchedule | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [editingPayment, setEditingPayment] = useState<Transaction | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [editingAmount, setEditingAmount] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const editSavingRef = useRef(false);
  const [editError, setEditError] = useState("");
  const modal = useModal();
  const filtered = useMemo(() => transactions.filter(transaction =>
    (mode === "all" || (mode === "payments" && transaction.category === "Paiement élève") || (mode === "expenses" && transaction.category !== "Paiement élève")) &&
    (!status || transaction.status === status) && (!kind || transaction.kind === kind) &&
    (transaction.label + transaction.category).toLowerCase().includes(query.toLowerCase())
  ), [transactions, query, mode, status, kind]);
  const title = mode === "payments" ? "Paiements des élèves" : mode === "expenses" ? "Dépenses et ventes" : "Opérations financières";

  useEffect(() => {
    if (mode !== "payments" || !selectedStudent) {
      setSchedule(null);
      setPaymentAmount("");
      return;
    }
    const controller = new AbortController();
    setScheduleLoading(true);
    setScheduleError("");
    setSchedule(null);
    fetch(`/api/student-fees?studentId=${encodeURIComponent(selectedStudent.id)}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Chargement de l’échéancier impossible.");
        return data as FeeSchedule;
      })
      .then(data => {
        setSchedule(data);
        const next = data.installments.find(item => item.remaining > 0);
        setPaymentAmount(next ? String(next.remaining) : "");
      })
      .catch(error => { if (!controller.signal.aborted) setScheduleError(error instanceof Error ? error.message : "Chargement de l’échéancier impossible."); })
      .finally(() => { if (!controller.signal.aborted) setScheduleLoading(false); });
    return () => controller.abort();
  }, [selectedStudent, mode]);

  useEffect(() => {
    if (!detailPayment?.studentId) {
      setDetailSchedule(null);
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError("");
    fetch(`/api/student-fees?studentId=${encodeURIComponent(detailPayment.studentId)}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Chargement du détail impossible.");
        return data as FeeSchedule;
      })
      .then(setDetailSchedule)
      .catch(error => { if (!controller.signal.aborted) setDetailError(error instanceof Error ? error.message : "Chargement du détail impossible."); })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [detailPayment]);

  const totalDue = schedule?.installments.reduce((total, installment) => total + installment.amount, 0) ?? 0;
  const totalPaid = schedule?.installments.reduce((total, installment) => total + installment.paid, 0) ?? 0;
  const totalRemaining = Math.max(totalDue - totalPaid, 0);
  const preview = useMemo(() => {
    let remaining = Number(paymentAmount) || 0;
    return (schedule?.installments ?? []).map(installment => {
      const amount = Math.min(remaining, installment.remaining);
      remaining -= amount;
      return { number: installment.number, amount };
    }).filter(item => item.amount > 0);
  }, [schedule, paymentAmount]);

  function openModal() {
    setSelectedStudent(null);
    setSchedule(null);
    setScheduleError("");
    setStudentError(false);
    setPaymentAmount("");
    modal.show();
  }

  function closeModal() {
    if (saving) return;
    modal.hide();
    setSelectedStudent(null);
    setSchedule(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (mode === "payments" && (!selectedStudent || !data.get("studentId"))) {
      setStudentError(true);
      return;
    }
    if (mode === "payments" && (!schedule || Number(paymentAmount) > totalRemaining || Number(paymentAmount) <= 0)) {
      setScheduleError("Saisissez un montant valide dans la limite du solde restant.");
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    let saved = false;
    try {
      saved = await addTransaction({
        currency: mode === "payments" ? "USD" : data.get("currency") as Currency,
        label: String(data.get("label")),
        studentId: mode === "payments" ? selectedStudent?.id ?? "" : "",
        category: String(data.get("category")),
        amount: Number(data.get("amount")),
        kind: mode === "payments" ? "income" : data.get("kind") as "income" | "expense"
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
    if (saved) {
      modal.hide();
      setSelectedStudent(null);
      setSchedule(null);
    }
  }

  function openEditPayment(transaction: Transaction) {
    const separator = transaction.label.indexOf(" — ");
    setEditingLabel(separator >= 0 ? transaction.label.slice(separator + 3) : transaction.label);
    setEditingAmount(String(transaction.amount));
    setEditError("");
    setEditingPayment(transaction);
  }

  async function updatePayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingPayment || editSavingRef.current) return;
    editSavingRef.current = true;
    setEditSaving(true);
    setEditError("");
    try {
      const response = await fetch("/api/student-fees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionId: editingPayment.id, amount: Number(editingAmount), label: editingLabel })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Modification du paiement impossible.");
      await refresh();
      setEditingPayment(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Modification du paiement impossible.");
    } finally {
      editSavingRef.current = false;
      setEditSaving(false);
    }
  }

  return <>
    <PageIntro title={title} text="Les entrées sont enregistrées directement. Seules les sorties nécessitent une validation de l’Admin principale." action={mode === "payments" && role === "finance" ? <div className="form-actions"><Link className="btn ghost" href="/finance/tranches"><ListChecks/>Tranches</Link><button className="btn primary" onClick={openModal}><Plus/>Nouveau paiement</button></div> : role === "finance" && <button className="btn primary" onClick={openModal}><Plus/>Nouvelle opération</button>}/>
    <section className="app-card table-card">
      <div className="table-tools">
        <SearchBox value={query} onChange={setQuery} placeholder="Rechercher une opération..."/>
        <select aria-label="Statut" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tous les statuts</option><option value="pending">En attente</option><option value="approved">Validées</option><option value="rejected">Refusées</option></select>
        <select aria-label="Type" value={kind} onChange={event => setKind(event.target.value)}><option value="">Tous les types</option><option value="income">Entrées</option><option value="expense">Sorties</option></select>
        <span>{filtered.length} opération(s)</span>
      </div>
      <div className="responsive-table"><table>
        <thead><tr><th>RÉFÉRENCE</th><th>OPÉRATION</th><th>CATÉGORIE</th>{mode === "payments" && <th>TRANCHE(S)</th>}<th>TYPE</th><th>MONTANT</th><th>DATE</th><th>STATUT</th>{mode === "payments" && <th>DÉTAIL</th>}{mode === "payments" && role === "finance" && <th>MODIFIER</th>}{role === "principal_admin" && <th>ACTIONS</th>}</tr></thead>
        <tbody>{filtered.map(transaction => <tr key={transaction.id}>
          <td><b>{transaction.id}</b></td><td><PaymentLabel label={transaction.label} studentId={transaction.studentId}/></td><td>{transaction.category}</td>
          {mode === "payments" && <td>{transaction.installments?.length ? transaction.installments.map(item => `T${item.number} : ${money(item.amount, transaction.currency)}`).join(" · ") : "—"}</td>}
          <td><span className={`type-pill ${transaction.kind}`}>{transaction.kind === "income" ? "Entrée" : "Sortie"}</span></td>
          <td className={transaction.kind === "income" ? "amount-income" : "amount-expense"}><b>{transaction.kind === "income" ? "+" : "−"}{money(transaction.amount, transaction.currency)}</b></td>
          <td>{transaction.date}</td><td><Status value={transaction.status}/></td>
          {mode === "payments" && <td><button className="btn ghost small" onClick={() => { setDetailPayment(transaction); setDetailSchedule(null); }}><Eye/>Détails</button></td>}
          {mode === "payments" && role === "finance" && <td>{transaction.status === "approved" && transaction.currency === "USD" && transaction.studentId ? <button className="btn ghost small" onClick={() => openEditPayment(transaction)}><Pencil/>Modifier</button> : "—"}</td>}
          {role === "principal_admin" && <td>{transaction.kind === "expense" && transaction.status === "pending" ? <ApprovalActions id={transaction.id} type="transaction" label={transaction.label}/> : <small>{transaction.kind === "income" ? "Entrée sans validation" : "Déjà traitée"}</small>}</td>}
        </tr>)}</tbody>
      </table></div>
    </section>
    {modal.open && <Modal title="Nouvelle opération" text="Les entrées sont enregistrées directement ; les sorties sont transmises à l’Admin principale." onClose={closeModal}>
      <form className="app-form" onSubmit={submit}>
        {mode === "payments" && <>
          <StudentPicker onSelect={setSelectedStudent}/>
          {studentError && <p role="alert">Sélectionnez un élève dans les résultats.</p>}
          {scheduleLoading && <p>Chargement des tranches…</p>}
          {scheduleError && <p role="status">{scheduleError}</p>}
          {schedule && <>
            <p><b>{schedule.className} · {schedule.level}</b> — frais totaux : {money(totalDue, "USD")} ; payé : {money(totalPaid, "USD")} ; reste : {money(totalRemaining, "USD")}.</p>
            <div className="responsive-table"><table><thead><tr><th>TRANCHE</th><th>MONTANT</th><th>PAYÉ</th><th>RESTE</th></tr></thead><tbody>
              {schedule.installments.map(installment => <tr key={installment.number}>
                <td>{installment.number}{installment.number === 1 ? "re" : "e"}</td>
                <td>{money(installment.amount, "USD")}</td>
                <td>{money(installment.paid, "USD")}</td><td>{money(installment.remaining, "USD")}</td>
              </tr>)}
            </tbody></table></div>
            {preview.length > 0 && <p>Répartition automatique : {preview.map(item => `tranche ${item.number} ${money(item.amount, "USD")}`).join(" puis ")}.</p>}
          </>}
          {selectedStudent && <>
            <Field label="Montant payé (USD)"><input name="amount" type="number" min="0.01" max={schedule ? totalRemaining : undefined} step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} disabled={!schedule || scheduleLoading} required/></Field>
            <input type="hidden" name="studentId" value={selectedStudent.id}/>
            <input type="hidden" name="currency" value="USD"/>
          </>}
        </>}
        <Field label="Libellé"><input name="label" required/></Field>
        <div className="form-row">{mode === "payments" ? <Field label="Type"><input value="Entrée" readOnly/><input type="hidden" name="kind" value="income"/></Field> : <Field label="Type"><select name="kind"><option value="income">Entrée</option><option value="expense">Sortie</option></select></Field>}</div>
        {mode === "payments" ? <input type="hidden" name="category" value="Paiement élève"/> : <>
          <Field label="Montant"><input name="amount" type="number" min="0.01" step="0.01" required/></Field>
          <Field label="Devise"><select name="currency" defaultValue="USD"><option value="USD">Dollar américain (USD)</option><option value="CDF">Franc congolais (CDF)</option></select></Field>
          <Field label="Catégorie"><select name="category" defaultValue="Matériel"><option>Matériel</option><option>Cantine</option><option>Entretien</option><option>Salaire</option><option>Autre</option></select></Field>
        </>}
        <div className="form-actions"><button type="button" className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn primary" aria-busy={saving} disabled={saving || (mode === "payments" && (!schedule || scheduleLoading || totalRemaining <= 0))}>{saving ? "Enregistrement…" : "Soumettre"}</button></div>
      </form>
    </Modal>}
    {detailPayment && <Modal title="Détail du paiement" text="Répartition de ce versement et situation actuelle des frais scolaires." onClose={() => { setDetailPayment(null); setDetailSchedule(null); }}>
      <div className="app-form">
        <p><b>Élève :</b> <PaymentLabel label={detailPayment.label} studentId={detailPayment.studentId}/></p>
        <p><b>Date :</b> {detailPayment.date} · <b>Versement :</b> {money(detailPayment.amount, detailPayment.currency)}</p>
        {detailLoading && <p>Chargement du détail…</p>}
        {detailError && <p role="alert">{detailError}</p>}
        {!detailPayment.studentId && <p>Aucun élève n’est associé à ce paiement.</p>}
        {detailSchedule && <>
          <p><b>Classe :</b> {detailSchedule.className} · {detailSchedule.level}</p>
          <p><b>Total des frais :</b> {money(detailSchedule.installments.reduce((sum, installment) => sum + installment.amount, 0), "USD")} · <b>Total payé :</b> {money(detailSchedule.installments.reduce((sum, installment) => sum + installment.paid, 0), "USD")} · <b>Total restant :</b> {money(detailSchedule.installments.reduce((sum, installment) => sum + installment.remaining, 0), "USD")}</p>
          <div className="responsive-table"><table><thead><tr><th>TRANCHE</th><th>MONTANT</th><th>PAYÉ PAR CE VERSEMENT</th><th>TOTAL PAYÉ</th><th>RESTE</th></tr></thead><tbody>
            {detailSchedule.installments.map(installment => <tr key={installment.number}>
              <td>{installment.number}{installment.number === 1 ? "re" : "e"}</td>
              <td>{money(installment.amount, "USD")}</td>
              <td>{money(detailPayment.installments?.find(item => item.number === installment.number)?.amount ?? 0, "USD")}</td>
              <td>{money(installment.paid, "USD")}</td>
              <td>{money(installment.remaining, "USD")}</td>
            </tr>)}
          </tbody><tfoot><tr>
            <th>Total</th>
            <th>{money(detailSchedule.installments.reduce((sum, installment) => sum + installment.amount, 0), "USD")}</th>
            <th>{money(detailPayment.amount, detailPayment.currency)}</th>
            <th>{money(detailSchedule.installments.reduce((sum, installment) => sum + installment.paid, 0), "USD")}</th>
            <th>{money(detailSchedule.installments.reduce((sum, installment) => sum + installment.remaining, 0), "USD")}</th>
          </tr></tfoot></table></div>
          <h3>Historique de tous les paiements</h3>
          <div className="responsive-table"><table><thead><tr><th>DATE</th><th>PAIEMENT</th><th>TRANCHE(S) PAYÉE(S)</th><th>MONTANT TOTAL</th><th>STATUT</th></tr></thead><tbody>
            {detailSchedule.history.map(payment => <tr key={payment.id} aria-current={payment.id === detailPayment.id ? "true" : undefined}>
              <td>{payment.date}</td>
              <td>{payment.label}</td>
              <td>{payment.installments.length ? payment.installments.map(item => `T${item.number} : ${money(item.amount, payment.currency)}`).join(" · ") : "Répartition indisponible"}</td>
              <td>{money(payment.amount, payment.currency)}</td>
              <td><Status value={payment.status}/></td>
            </tr>)}
            {!detailSchedule.history.length && <tr><td colSpan={5}>Aucun paiement enregistré pour cet élève.</td></tr>}
          </tbody></table></div>
        </>}
        <div className="form-actions"><button type="button" className="btn primary" onClick={() => { setDetailPayment(null); setDetailSchedule(null); }}>Fermer</button></div>
      </div>
    </Modal>}
    {editingPayment && <Modal title="Modifier le paiement élève" text="La répartition par tranche sera recalculée automatiquement après l’enregistrement." onClose={() => { if (!editSavingRef.current) setEditingPayment(null); }}>
      <form className="app-form" onSubmit={updatePayment}>
        <p><b>Élève :</b> <PaymentLabel label={editingPayment.label} studentId={editingPayment.studentId}/></p>
        <Field label="Libellé du paiement"><input value={editingLabel} onChange={event => setEditingLabel(event.target.value)} maxLength={200} required/></Field>
        <Field label="Montant payé (USD)"><input type="number" min="0.01" max="1000000" step="0.01" value={editingAmount} onChange={event => setEditingAmount(event.target.value)} required/></Field>
        {editError && <p role="alert">{editError}</p>}
        <div className="form-actions"><button type="button" className="btn ghost" disabled={editSaving} onClick={() => setEditingPayment(null)}>Annuler</button><button className="btn primary" aria-busy={editSaving} disabled={editSaving}>{editSaving ? "Enregistrement…" : "Enregistrer"}</button></div>
      </form>
    </Modal>}
  </>;
}
