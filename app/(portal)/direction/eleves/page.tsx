"use client";

import { useMemo, useRef, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { useStore } from "@/app/providers";
import { StudentNameLink } from "@/components/student-name-link";
import { Field, Modal, PageIntro, SearchBox, Status, useModal } from "@/components/ui";
import { studentStatuses, type Student, type StudentForm } from "@/lib/types";

export default function Students() {
  const { students, classes, addStudent, updateStudent, role } = useStore();
  const [query, setQuery] = useState("");
  const [classId, setClassId] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const modal = useModal();
  const list = useMemo(() => students.filter(student =>
    (!classId || classes.some(schoolClass => schoolClass.id === classId && schoolClass.name === student.className)) &&
    (!status || student.status === status) &&
    [student.name, student.registrationNumber ?? student.id, student.className, student.guardian].join(" ").toLowerCase().includes(query.toLowerCase())
  ), [students, classes, query, classId, status]);

  function openCreate() {
    setEditing(null);
    modal.show();
  }

  function openEdit(student: Student) {
    setEditing(student);
    modal.show();
  }

  function closeModal() {
    if (savingRef.current) return;
    modal.hide();
    setEditing(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const value: StudentForm = {
      registrationNumber: String(data.get("registrationNumber") ?? ""),
      enrolledAt: String(data.get("enrolledAt") ?? ""),
      name: String(data.get("name")),
      gender: data.get("gender") as "F" | "M",
      classId: String(data.get("classId")),
      guardian: String(data.get("guardian")),
      phone: String(data.get("phone")),
      guardianEmail: String(data.get("guardianEmail")),
      status: String(data.get("status")) as StudentForm["status"]
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = editing ? await updateStudent(editing.id, value) : await addStudent(value);
      if (saved) {
        modal.hide();
        setEditing(null);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return <>
    <PageIntro title="Gestion des élèves" text={`${students.length} élèves enregistrés dans Glory House.`} action={role !== "finance" && <button className="btn primary" onClick={openCreate}><Plus/>Ajouter un élève</button>}/>
    <section className="app-card table-card">
      <div className="table-tools">
        <SearchBox value={query} onChange={setQuery} placeholder="Nom, matricule, classe ou parent…"/>
        <select aria-label="Classe" value={classId} onChange={event => setClassId(event.target.value)}><option value="">Toutes les classes</option>{classes.map(schoolClass => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select>
        <select aria-label="Statut" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tous les statuts</option>{studentStatuses.map(value => <option key={value}>{value}</option>)}</select>
        <span>{list.length} résultat(s)</span>
      </div>
      <div className="responsive-table"><table>
        <thead><tr><th>MATRICULE</th><th>ÉLÈVE</th><th>CLASSE</th><th>PARENTS / TUTEUR</th><th>TÉLÉPHONE</th><th>STATUT</th>{role !== "finance" && <th>ACTIONS</th>}</tr></thead>
        <tbody>{list.map(student => <tr key={student.id}>
          <td><b>{student.registrationNumber ?? student.id}</b></td>
          <td><span className="avatar">{student.name.split(" ").map(name => name[0]).slice(0, 2)}</span><StudentNameLink id={student.id} name={student.name}/></td>
          <td>{student.className}</td><td>{student.guardian || "—"}</td><td>{student.phone}</td><td><Status value={student.status}/></td>
          {role !== "finance" && <td><button className="btn ghost" onClick={() => openEdit(student)}><Pencil/>Modifier</button></td>}
        </tr>)}</tbody>
      </table></div>
    </section>
    {modal.open && <Modal title={editing ? "Modifier l’élève" : "Ajouter un élève"} text={editing ? "Mettez à jour les informations du dossier élève." : "Créez le dossier administratif de l’élève."} onClose={closeModal}>
      <form className="app-form" onSubmit={submit}>
        <Field label="Nom complet"><input name="name" defaultValue={editing?.name ?? ""} required/></Field>
        <div className="form-row">
          <Field label="Sexe"><select name="gender" defaultValue={editing?.gender ?? "F"}><option value="F">Féminin</option><option value="M">Masculin</option></select></Field>
          <Field label="Classe"><select name="classId" defaultValue={classes.find(schoolClass => schoolClass.name === editing?.className)?.id ?? classes[0]?.id ?? ""} required>{classes.map(schoolClass => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></Field>
        </div>
        {editing && <div className="form-row">
          <Field label="Matricule"><input name="registrationNumber" defaultValue={editing.registrationNumber ?? ""} maxLength={8} minLength={8} pattern="(?=.*[A-Fa-f])(?=.*[0-9])[A-Fa-f0-9]{8}" title="8 caractères : lettres A à F et chiffres, avec au moins une lettre et un chiffre." onChange={event => { event.currentTarget.value = event.currentTarget.value.toUpperCase(); }} required/></Field>
          <Field label="Date d’inscription"><input name="enrolledAt" type="date" defaultValue={editing.enrolledAt ?? ""} required/></Field>
        </div>}
        <Field label="Nom du parent ou tuteur"><input name="guardian" defaultValue={editing?.guardian ?? ""} required/></Field>
        <div className="form-row">
          <Field label="Téléphone"><input name="phone" defaultValue={editing?.phone ?? ""} required/></Field>
          <Field label="E-mail du parent ou tuteur"><input name="guardianEmail" type="email" maxLength={254} defaultValue={editing?.guardianEmail ?? ""} required/></Field>
        </div>
        {editing && <Field label="Statut"><select name="status" defaultValue={editing.status}>{studentStatuses.map(value => <option key={value}>{value}</option>)}</select></Field>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn primary" aria-busy={saving} disabled={saving || classes.length === 0}>{saving ? "Enregistrement…" : editing ? "Enregistrer" : "Créer le dossier"}</button>
        </div>
        {classes.length === 0 && <p role="alert">Créez d’abord une classe pour inscrire un élève.</p>}
      </form>
    </Modal>}
  </>;
}
