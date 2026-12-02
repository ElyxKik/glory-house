"use client";

import { useState } from "react";
import { Plus, School, Users } from "lucide-react";
import { useStore } from "@/app/providers";
import { Field, Modal, PageIntro, useModal } from "@/components/ui";
import { classLevels } from "@/lib/types";

export default function Classes() {
  const { classes, addClass, role } = useStore();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [saving, setSaving] = useState(false);
  const modal = useModal();
  const filterLevels = new Set([...classLevels, ...classes.map(schoolClass => schoolClass.level).filter(Boolean)]);
  const visibleClasses = classes.filter(schoolClass =>
    (!level || schoolClass.level === level) &&
    (schoolClass.name + " " + schoolClass.teacher).toLowerCase().includes(query.toLowerCase())
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    const saved = await addClass({
      name: String(form.get("name")),
      level: String(form.get("level")),
      teacher: String(form.get("teacher"))
    });
    setSaving(false);
    if (saved) modal.hide();
  }

  return <>
    <PageIntro title="Classes" text="Organisation des classes, titulaires et effectifs." action={role !== "finance" && <button className="btn primary" onClick={modal.show}><Plus/>Créer une classe</button>}/>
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
      </article>)}
    </section>
    {modal.open && <Modal title="Créer une classe" text="Ajoutez une nouvelle classe à l’organisation scolaire." onClose={modal.hide}>
      <form className="app-form" onSubmit={submit}>
        <div className="form-row">
          <Field label="Nom"><input name="name" placeholder="Ex. 2e B" required/></Field>
          <Field label="Degré"><select name="level" defaultValue="" required>
            <option value="" disabled>Choisir un degré</option>
            {classLevels.map(option => <option key={option}>{option}</option>)}
          </select></Field>
        </div>
        <Field label="Titulaire"><input name="teacher" required/></Field>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={modal.hide}>Annuler</button>
          <button className="btn primary" disabled={saving}>Créer</button>
        </div>
      </form>
    </Modal>}
  </>;
}
