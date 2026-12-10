"use client";

import { useRef, useState } from "react";
import { Pencil, Plus, School, Trash2, Users } from "lucide-react";
import { useStore } from "@/app/providers";
import { Field, Modal, PageIntro, useModal } from "@/components/ui";
import { classLevels, type SchoolClass } from "@/lib/types";

export default function Classes() {
  const { classes, addClass, updateClass, deleteClass, role } = useStore();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const modal = useModal();
  const filterLevels = new Set([...classLevels, ...classes.map(schoolClass => schoolClass.level).filter(Boolean)]);
  const visibleClasses = classes.filter(schoolClass =>
    (!level || schoolClass.level === level) &&
    (schoolClass.name + " " + schoolClass.teacher).toLowerCase().includes(query.toLowerCase())
  );

  function openCreate() {
    setEditing(null);
    modal.show();
  }

  function openEdit(schoolClass: SchoolClass) {
    setEditing(schoolClass);
    modal.show();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    const form = new FormData(event.currentTarget);
    const value = {
      name: String(form.get("name")),
      level: String(form.get("level")),
      teacher: String(form.get("teacher"))
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = editing ? await updateClass(editing.id, value) : await addClass(value);
      if (saved) {
        modal.hide();
        setEditing(null);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove(schoolClass: SchoolClass) {
    if (savingRef.current || !window.confirm(`Supprimer la classe « ${schoolClass.name} » ?`)) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await deleteClass(schoolClass.id);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function closeModal() {
    if (saving) return;
    modal.hide();
    setEditing(null);
  }

  return <>
    <PageIntro title="Classes" text="Organisation des classes, titulaires et effectifs." action={role !== "finance" && <button className="btn primary" onClick={openCreate}><Plus/>Créer une classe</button>}/>
    <div className="table-tools">
      <input aria-label="Rechercher une classe" placeholder="Classe ou titulaire..." value={query} onChange={event => setQuery(event.target.value)}/>
      <select aria-label="Degré" value={level} onChange={event => setLevel(event.target.value)}>
        <option value="">Tous les degrés</option>
        {[...filterLevels].map(option => <option key={option}>{option}</option>)}
      </select>
    </div>
    <section className="class-grid">
      {visibleClasses.map(schoolClass => <article className="app-card class-card" key={schoolClass.id}>
        <div className="class-title"><i><School/></i><div><h3>{schoolClass.name}</h3><p>{schoolClass.level}</p></div></div>
        <div className="class-teacher"><small>Titulaire</small><b>{schoolClass.teacher}</b></div>
        <div className="capacity"><div><Users/><span>Nombre d’élèves</span></div><b>{schoolClass.students}</b></div>
        {role !== "finance" && <div className="form-actions">
          <button className="btn ghost" onClick={() => openEdit(schoolClass)}><Pencil/>Modifier</button>
          <button className="btn ghost" aria-busy={saving} onClick={() => remove(schoolClass)} disabled={saving}><Trash2/>{saving ? "Suppression…" : "Supprimer"}</button>
        </div>}
      </article>)}
    </section>
    {modal.open && <Modal title={editing ? "Modifier la classe" : "Créer une classe"} text={editing ? "Mettez à jour les informations de la classe." : "Ajoutez une nouvelle classe à l’organisation scolaire."} onClose={closeModal}>
      <form className="app-form" onSubmit={submit}>
        <div className="form-row">
          <Field label="Nom"><input name="name" placeholder="Ex. 2e B" defaultValue={editing?.name ?? ""} required/></Field>
          <Field label="Degré"><select name="level" defaultValue={editing?.level ?? ""} required>
            <option value="" disabled>Choisir un degré</option>
            {classLevels.map(option => <option key={option}>{option}</option>)}
          </select></Field>
        </div>
        <Field label="Titulaire"><input name="teacher" defaultValue={editing?.teacher ?? ""} required/></Field>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn primary" aria-busy={saving} disabled={saving}>{saving ? "Enregistrement…" : editing ? "Enregistrer" : "Créer"}</button>
        </div>
      </form>
    </Modal>}
  </>;
}
