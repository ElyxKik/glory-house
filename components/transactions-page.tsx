"use client";

import type { Currency } from "@/lib/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Plus } from "lucide-react";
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
  const { transactions, addTransaction, role } = useStore();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [studentError, setStudentError] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [selectedStudent, setSelectedStudent] = useState<PaymentStudent | null>(null);
  const [schedule, setSchedule] = useState<FeeSchedule | null>(null);
  const [scheduleAmounts, setScheduleAmounts] = useState<number[]>([]);
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const scheduleSavingRef = useRef(false);
  const [scheduleError, setScheduleError] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [detailPayment, setDetailPayment] = useState<Transaction | null>(null);
  const [detailSchedule, setDetailSchedule] = useState<FeeSchedule | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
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
      setScheduleAmounts([]);
      setScheduleDirty(false);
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
        setScheduleAmounts(data.installments.map(item => item.amount));
        setScheduleDirty(false);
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

  const totalDue = scheduleAmounts.length === 3 ? scheduleAmounts.reduce((total, amount) => total + amount, 0) : schedule?.installments.reduce((total, installment) => total + installment.amount, 0) ?? 0;
  const totalPaid = schedule?.installments.reduce((total, installment) => total + installment.paid, 0) ?? 0;
  const totalRemaining = Math.max(totalDue - totalPaid, 0);
  const preview = useMemo(() => {
    let remaining = Number(paymentAmount) || 0;
    return (schedule?.installments ?? []).map((installment, index) => {
      const installmentRemaining = Math.max((scheduleAmounts[index] ?? installment.amount) - installment.paid, 0);
      const amount = Math.min(remaining, installmentRemaining);
      remaining -= amount;
      return { number: installment.number, amount };
    }).filter(item => item.amount > 0);
  }, [schedule, scheduleAmounts, paymentAmount]);

  function openModal() {
    setSelectedStudent(null);
    setSchedule(null);
      setScheduleDirty(false);
    setScheduleError("");
    setStudentError(false);
    setPaymentAmount("");
    modal.show();
  }

  function closeModal() {
    if (saving || scheduleSaving) return;
    modal.hide();
    setSelectedStudent(null);
    setSchedule(null);
  }

  async function saveSchedule() {
    if (!selectedStudent || scheduleAmounts.length !== 3 || scheduleSavingRef.current) return;
    scheduleSavingRef.current = true;
    setScheduleSaving(true);
    setScheduleError("");
    try {
      const response = await fetch("/api/student-fees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: selectedStudent.id, amounts: scheduleAmounts })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Modification de l’échéancier impossible.");
      const refreshed = await fetch(`/api/student-fees?studentId=${encodeURIComponent(selectedStudent.id)}`, { cache: "no-store" });
      const current = await refreshed.json();
      if (!refreshed.ok) throw new Error(current.error ?? "Rechargement de l’échéancier impossible.");
      setSchedule(current as FeeSchedule);
      setScheduleAmounts((current as FeeSchedule).installments.map(item => item.amount));
      setScheduleDirty(false);
      setScheduleError("Montants des tranches enregistrés.");
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Modification de l’échéancier impossible.");
    } finally {
      scheduleSavingRef.current = false;
      setScheduleSaving(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (mode === "payments" && (!selectedStudent || !data.get("studentId"))) {
      setStudentError(true);
      return;
    }
    if (mode === "payments" && scheduleDirty) {
      setScheduleError("Enregistrez les montants des tranches avant de saisir le paiement.");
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

  return <>
    <PageIntro title={title} text="Les entrées sont enregistrées directement. Seules les sorties nécessitent une validation de l’Admin principale." action={role === "finance" && <button className="btn primary" onClick={openModal}><Plus/>Nouvelle opération</button>}/>
    <section className="app-card table-card">
      <div className="table-tools">
        <SearchBox value={query} onChange={setQuery} placeholder="Rechercher une opération..."/>
        <select aria-label="Statut" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tous les statuts</option><option value="pending">En attente</option><option value="approved">Validées</option><option value="rejected">Refusées</option></select>
        <select aria-label="Type" value={kind} onChange={event => setKind(event.target.value)}><option value="">Tous les types</option><option value="income">Entrées</option><option value="expense">Sorties</option></select>
        <span>{filtered.length} opération(s)</span>
      </div>
      <div className="responsive-table"><table>
        <thead><tr><th>RÉFÉRENCE</th><th>OPÉRATION</th><th>CATÉGORIE</th>{mode === "payments" && <th>TRANCHE(S)</th>}<th>TYPE</th><th>MONTANT</th><th>DATE</th><th>STATUT</th>{mode === "payments" && <th>DÉTAIL</th>}{role === "principal_admin" && <th>ACTIONS</th>}</tr></thead>
        <tbody>{filtered.map(transaction => <tr key={transaction.id}>
          <td><b>{transaction.id}</b></td><td><PaymentLabel label={transaction.label} studentId={transaction.studentId}/></td><td>{transaction.category}</td>
          {mode === "payments" && <td>{transaction.installments?.length ? transaction.installments.map(item => `T${item.number} : ${money(item.amount, transaction.currency)}`).join(" · ") : "—"}</td>}
          <td><span className={`type-pill ${transaction.kind}`}>{transaction.kind === "income" ? "Entrée" : "Sortie"}</span></td>
          <td className={transaction.kind === "income" ? "amount-income" : "amount-expense"}><b>{transaction.kind === "income" ? "+" : "−"}{money(transaction.amount, transaction.currency)}</b></td>
          <td>{transaction.date}</td><td><Status value={transaction.status}/></td>
          {mode === "payments" && <td><button className="btn ghost small" onClick={() => { setDetailPayment(transaction); setDetailSchedule(null); }}><Eye/>Détails</button></td>}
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
              {schedule.installments.map((installment, index) => <tr key={installment.number}>
                <td>{installment.number}{installment.number === 1 ? "re" : "e"}</td>
                <td>{role === "finance" ? <input aria-label={`Montant tranche ${installment.number}`} type="number" min="0" step="0.01" value={scheduleAmounts[index] ?? ""} onChange={event => { setScheduleAmounts(current => current.map((amount, item) => item === index ? Number(event.target.value) : amount)); setScheduleDirty(true); setScheduleError(""); }}/> : money(installment.amount, "USD")}</td>
                <td>{money(installment.paid, "USD")}</td><td>{money(Math.max((scheduleAmounts[index] ?? installment.amount) - installment.paid, 0), "USD")}</td>
              </tr>)}
            </tbody></table></div>
            {role === "finance" && <button type="button" className="btn ghost" aria-busy={scheduleSaving} onClick={saveSchedule} disabled={scheduleSaving}>{scheduleSaving ? "Enregistrement…" : "Enregistrer les montants des tranches"}</button>}
            <Field label="Montant payé (USD)"><input name="amount" type="number" min="0.01" max={totalRemaining} step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required/></Field>
            {preview.length > 0 && <p>Répartition automatique : {preview.map(item => `tranche ${item.number} ${money(item.amount, "USD")}`).join(" puis ")}.</p>}
            <input type="hidden" name="studentId" value={selectedStudent?.id ?? ""}/>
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
        <div className="form-actions"><button type="button" className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn primary" aria-busy={saving} disabled={saving || (mode === "payments" && (!schedule || scheduleLoading || scheduleDirty || totalRemaining <= 0))}>{saving ? "Enregistrement…" : "Soumettre"}</button></div>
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
  </>;
}
