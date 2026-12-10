"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Save } from "lucide-react";
import { useStore } from "@/app/providers";
import { studentFeeLevels, type StudentFeeLevel } from "@/lib/types";
import { Field, money, PageIntro } from "@/components/ui";

type FeeLevelSchedule = {
  level: StudentFeeLevel;
  installment_1_amount: number;
  installment_2_amount: number;
  installment_3_amount: number;
};

const levelNames: Record<StudentFeeLevel, string> = {
  Maternelle: "Maternelle (Crèche incluse)",
  Primaire: "Primaire",
  Secondaire: "Secondaire",
  Humanité: "Humanité"
};

export default function FeeInstallmentsPage() {
  const { role } = useStore();
  const [schedules, setSchedules] = useState<FeeLevelSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingLevel, setSavingLevel] = useState<StudentFeeLevel | null>(null);
  const savingRef = useRef(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/student-fee-levels", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Chargement des montants impossible.");
        setSchedules(data.schedules.map((item: FeeLevelSchedule) => ({
          level: item.level,
          installment_1_amount: Number(item.installment_1_amount),
          installment_2_amount: Number(item.installment_2_amount),
          installment_3_amount: Number(item.installment_3_amount)
        })));
      })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "Chargement des montants impossible."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  function updateAmount(level: StudentFeeLevel, index: number, amount: number) {
    setSchedules(current => current.map(schedule => {
      if (schedule.level !== level) return schedule;
      if (index === 0) return { ...schedule, installment_1_amount: amount };
      if (index === 1) return { ...schedule, installment_2_amount: amount };
      return { ...schedule, installment_3_amount: amount };
    }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>, schedule: FeeLevelSchedule) {
    event.preventDefault();
    if (savingRef.current || role !== "finance") return;
    savingRef.current = true;
    setSavingLevel(schedule.level);
    setMessage("");
    try {
      const response = await fetch("/api/student-fee-levels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level: schedule.level, amounts: [schedule.installment_1_amount, schedule.installment_2_amount, schedule.installment_3_amount] })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Enregistrement impossible.");
      setMessage(`Montants enregistrés pour ${levelNames[schedule.level]}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enregistrement impossible.");
    } finally {
      savingRef.current = false;
      setSavingLevel(null);
    }
  }

  return <>
    <PageIntro title="Montants des tranches" text="Définissez les frais scolaires de référence par niveau. Ces montants servent à calculer automatiquement la répartition des paiements." action={<Link className="btn ghost" href="/finance/paiements"><ArrowLeft/>Retour aux paiements</Link>}/>
    {message && <p role="status">{message}</p>}
    {loading && <p>Chargement des montants…</p>}
    {!loading && !schedules.length && <p role="alert">Aucun montant n’est configuré. Appliquez la migration 019_student_fee_level_schedules.sql.</p>}
    <section className="class-grid">
      {studentFeeLevels.map(level => {
        const schedule = schedules.find(item => item.level === level);
        if (!schedule) return null;
        const amounts = [schedule.installment_1_amount, schedule.installment_2_amount, schedule.installment_3_amount];
        return <form className="app-card app-form" key={level} onSubmit={event => save(event, schedule)}>
          <div className="card-head"><div><h3>{levelNames[level]}</h3><p>Total : {money(amounts.reduce((sum, amount) => sum + (Number(amount) || 0), 0), "USD")}</p></div></div>
          {amounts.map((amount, index) => <Field key={index} label={`${index + 1}${index === 0 ? "re" : "e"} tranche (USD)`}>
            <input type="number" min="0" max="1000000" step="0.01" value={amount} disabled={role !== "finance" || savingLevel !== null} onChange={event => updateAmount(level, index, Number(event.target.value))}/>
          </Field>)}
          {role === "finance" && <button className="btn primary" aria-busy={savingLevel === level} disabled={savingLevel !== null}>
            <Save/>{savingLevel === level ? "Enregistrement…" : "Enregistrer"}
          </button>}
        </form>;
      })}
    </section>
  </>;
}
