"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/app/providers";
import { StudentNameLink } from "@/components/student-name-link";
import { Field, PageIntro } from "@/components/ui";
import { attendanceLabels, type AttendanceStatus, type AttendanceStudent } from "@/lib/attendance";

const attendanceOptions = Object.keys(attendanceLabels) as AttendanceStatus[];
const schoolDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Kinshasa", dateStyle: "short" });

export default function AttendancePage() {
  const { classes } = useStore();
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(() => schoolDate.format(new Date()));

  return <>
    <PageIntro title="Présences par classe" text="Sélectionnez une classe et une date pour faire l’appel ou consulter un relevé."/>
    <div className="app-card table-tools">
      <Field label="Classe">
        <select value={classId} onChange={event => setClassId(event.target.value)}>
          <option value="">Choisir une classe</option>
          {classes.map(schoolClass => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}
        </select>
      </Field>
      <Field label="Date">
        <input type="date" value={date} onChange={event => setDate(event.target.value)}/>
      </Field>
    </div>
    {classId && date && <AttendanceRegister key={classId + date} classId={classId} date={date}/>}
  </>;
}

function AttendanceRegister({ classId, date }: { classId: string; date: string }) {
  const [students, setStudents] = useState<AttendanceStudent[] | null>(null);
  const [changes, setChanges] = useState<Record<string, AttendanceStatus>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ classId, date });
    async function load() {
      try {
        const response = await fetch(`/api/attendance?${query}`, {
          signal: controller.signal,
          cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setStudents(data.students);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Chargement impossible.");
      }
    }
    void load();
    return () => controller.abort();
  }, [classId, date]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !students) return;
    const marks = Object.entries(changes).map(([studentId, status]) => ({ studentId, status }));
    if (!marks.length) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classId, date, marks })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setStudents(students.map(student => ({ ...student, status: changes[student.id] ?? student.status })));
      setChanges({});
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Enregistrement impossible.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!students) return <p role={error ? "alert" : "status"}>{error || "Chargement de la liste de présence…"}</p>;
  if (!students.length) return <p className="empty-state">Aucun élève sur la liste de cette classe pour cette date.</p>;

  const rows = students.map(student => ({ ...student, status: changes[student.id] ?? student.status }));
  const counts = { present: 0, absent: 0, sick: 0, unmarked: 0 };
  for (const row of rows) counts[row.status ?? "unmarked"]++;

  return <form className="app-card table-card attendance-register" onSubmit={save}>
    <div className="card-head">
      <div><h3>Feuille de présence</h3>
        <p>{counts.present} présent(s) · {counts.absent} absent(s) · {counts.sick} malade(s) · {counts.unmarked} à renseigner</p>
      </div>
    </div>
    <div className="responsive-table">
      <table>
        <thead><tr><th scope="col">Élève</th>{attendanceOptions.map(status => <th scope="col" key={status}>{attendanceLabels[status]}</th>)}</tr></thead>
        <tbody>{rows.map(student => <tr key={student.id}>
          <td><StudentNameLink id={student.id} name={student.name}/></td>
          {attendanceOptions.map(status => <td key={status}>
            <input type="radio" name={student.id} value={status} checked={student.status === status}
              aria-label={`${student.name} · ${attendanceLabels[status]}`} disabled={saving}
              onChange={() => { setChanges(current => ({ ...current, [student.id]: status })); setSaved(false); }}/>
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="form-actions">
      <button className="btn primary" aria-busy={saving} disabled={saving || !Object.keys(changes).length}>{saving ? "Enregistrement…" : "Enregistrer les présences"}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Présences enregistrées.</p>}
  </form>;
}
