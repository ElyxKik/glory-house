"use client";
import { ApprovalActions } from "@/components/approval-actions";
import { PaymentLabel, StudentNameLink } from "@/components/student-name-link";
import Link from "next/link";
import { ArrowDownLeft,ArrowUpRight,BookOpen,ClipboardCheck,FileText,School,Users,WalletCards } from "lucide-react";
import { currencies } from "@/lib/types";
import { useStore } from "@/app/providers";
import { money,PageIntro,Status } from "@/components/ui";

export default function Dashboard(){
  const store=useStore();
  if(store.role==="direction") return <DirectionDashboard/>;
  if(store.role==="finance") return <FinanceDashboard/>;
  return <AdminDashboard/>;
}

function AdminDashboard(){
  const{students,classes,requests,transactions}=useStore();
  const { income, expense, balance, note } = financialTotals(transactions);
  const pending=requests.filter(x=>x.status==="pending_admin").length+transactions.filter(x=>x.kind==="expense"&&x.status==="pending").length;
  return <><PageIntro title="Vue générale de l’école" text="Pilotage consolidé de Glory House et éléments nécessitant votre validation." action={<Link className="btn primary" href="/validations"><ClipboardCheck/>Ouvrir les validations</Link>}/><Stats items={[["Encaissements validés",income,"Entrées approuvées","blue","in"],["Dépenses validées",expense,"Sorties approuvées","red","out"],["Solde actuel",balance,note,"blue","wallet"],["Effectif total",String(students.length),`${classes.length} classes actives`,"blue","users"],["À valider",String(pending),"Demandes et sorties","red","check"]]}/><div className="dashboard-grid"><RequestsCard title="Demandes à valider" filter="pending_admin"/><TransactionsCard title="Opérations à valider" onlyPending/><RecentStudents/></div></>;
}

function DirectionDashboard(){
  const{students,classes,requests}=useStore();
  const active=students.filter(x=>x.status==="Actif").length;
  const capacity=classes.reduce((s,c)=>s+(c.capacity ?? 0),0),enrolled=classes.filter(c=>c.capacity !== null).reduce((s,c)=>s+c.students,0);
  const processing=requests.filter(x=>x.status==="pending_admin").length;
  return <><PageIntro title="Tableau de bord de la Direction" text="Suivi administratif, pédagogique et organisationnel de l’école." action={<Link className="btn primary" href="/direction/demandes"><FileText/>Faire une demande</Link>}/><Stats items={[["Élèves actifs",String(active),`${students.length-active} élève(s) avec un autre statut`,"blue","users"],["Classes actives",String(classes.length),"Classes de l’établissement","red","school"],["Taux d’occupation",capacity ? `${Math.round(enrolled/capacity*100)}%` : "—","Classes avec capacité renseignée","blue","book"],["Demandes en cours",String(processing),"Finance ou Admin","red","check"]]}/><div className="dashboard-grid"><section className="app-card"><div className="card-head"><div><h3>Occupation des classes</h3><p>Effectifs et capacité par classe</p></div><Link href="/direction/classes">Gérer →</Link></div><div className="direction-classes">{classes.slice(0,5).map(c=><div key={c.id}><span><b>{c.name}</b><small>{c.teacher}</small></span><i><em style={{width:`${c.capacity ? c.students/c.capacity*100 : 0}%`}}/></i><strong>{c.capacity ? `${c.students}/${c.capacity}` : `${c.students} élèves`}</strong></div>)}</div></section><RequestsCard title="Mes demandes récentes"/><RecentStudents/></div></>;
}

function FinanceDashboard(){
  const{requests,transactions}=useStore();
  const { income, expense, balance, note } = financialTotals(transactions);
  const toEvaluate=requests.filter(x=>x.status==="pending_admin").length;
  const waiting=transactions.filter(x=>x.kind==="expense"&&x.status==="pending").length;
  return <><PageIntro title="Tableau de bord Finance" text="Suivi des entrées, sorties et demandes transmises par la Direction." action={<Link className="btn primary" href="/finance/operations"><WalletCards/>Nouvelle opération</Link>}/><Stats items={[["Total des entrées",income,"Opérations validées","blue","in"],["Total des sorties",expense,"Opérations validées","red","out"],["Solde actuel",balance,note,"blue","wallet"],["Demandes envoyées directement à l’Admin",String(toEvaluate),`${waiting} opération(s) en attente`,"red","check"]]}/><div className="dashboard-grid"><TransactionsCard title="Activité financière récente"/></div></>;
}

type StatItem=[string,string,string,"blue"|"red","in"|"out"|"users"|"check"|"school"|"book"|"wallet"];
function Stats({items}:{items:StatItem[]}){const icons={in:ArrowDownLeft,out:ArrowUpRight,users:Users,check:ClipboardCheck,school:School,book:BookOpen,wallet:WalletCards};return <section className="app-stats">{items.map(([label,value,note,color,icon])=>{const Icon=icons[icon];return <article key={label}><i className={color}><Icon/></i><div><p>{label}</p><h3>{value}</h3><small>{note}</small></div></article>})}</section>}
function RequestsCard({title,filter}:{title:string;filter?:"pending_admin"}){const{requests,role}=useStore();const list=filter?requests.filter(x=>x.status===filter):requests;return <section className="app-card"><div className="card-head"><div><h3>{title}</h3><p>Circuit Direction → Admin</p></div><Link href="/direction/demandes">Voir tout →</Link></div><div className="simple-list">{list.slice(0,5).map(r=><div key={r.id}><i><BookOpen/></i><div><b>{r.subject}</b><small>{r.category} · {r.createdAt}</small></div><strong>{r.amount?money(r.amount,r.currency):"—"}</strong><Status value={r.status}/>{role==="principal_admin"&&r.status==="pending_admin"&&<ApprovalActions id={r.id} type="request" label={r.subject}/>}</div>)}{!list.length&&<p className="empty-state">Aucune demande dans cette catégorie.</p>}</div></section>}
function TransactionsCard({title,onlyPending=false}:{title:string;onlyPending?:boolean}){const{transactions,role}=useStore();const list=onlyPending?transactions.filter(x=>x.kind==="expense"&&x.status==="pending"):transactions;return <section className="app-card"><div className="card-head"><div><h3>{title}</h3><p>Mouvements financiers</p></div><Link href="/finance/operations">Voir tout →</Link></div><div className="compact-list">{list.slice(0,5).map(t=><div key={t.id}><span className={t.kind}>{t.kind==="income"?"+":"−"}</span><div><b><PaymentLabel label={t.label} studentId={t.studentId}/></b><small>{t.date}</small></div><strong>{money(t.amount,t.currency)}</strong>{role==="principal_admin"&&t.kind==="expense"&&t.status==="pending"&&<ApprovalActions id={t.id} type="transaction" label={t.label}/>}</div>)}{!list.length&&<p className="empty-state">Aucune opération à afficher.</p>}</div></section>}
function financialTotals(items: ReturnType<typeof useStore>["transactions"]) {
  const approved = items.filter(item => item.status === "approved");
  const totals = currencies.map(currency => {
    const amounts = { income: 0, expense: 0 };
    for (const item of approved) {
      if (item.currency === currency) amounts[item.kind] += item.amount;
    }
    return {
      income: money(amounts.income, currency),
      expense: money(amounts.expense, currency),
      balance: money(amounts.income - amounts.expense, currency)
    };
  });
  const unclassified = approved.filter(item => !item.currency).length;
  return {
    income: totals.map(item => item.income).join(" / "),
    expense: totals.map(item => item.expense).join(" / "),
    balance: totals.map(item => item.balance).join(" / "),
    note: unclassified ? `${unclassified} opération(s) validée(s) à qualifier, hors totaux` : "Entrées moins sorties approuvées"
  };
}

function RecentStudents() {
  const { students } = useStore();
  return <section className="app-card">
    <div className="card-head"><h3>Élèves récemment inscrits</h3><Link href="/direction/eleves">Voir tous les élèves →</Link></div>
    <div className="simple-list">
      {students.slice(0, 5).map(student => <div key={student.id}>
        <i><Users/></i>
        <div><StudentNameLink id={student.id} name={student.name}/><small>{student.className || "Sans classe"}</small></div>
        <Status value={student.status}/>
      </div>)}
      {!students.length && <p className="empty-state">Aucun élève inscrit.</p>}
    </div>
  </section>;
}
