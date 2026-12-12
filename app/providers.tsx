"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Modal } from "@/components/ui";
import type { Role, SchoolClass, SchoolRequest, StaffUser, Student, StudentForm, Transaction } from "@/lib/types";
type Store = { role: Role; name: string; setRole: (r: Role) => void; refresh: () => Promise<void>; students: Student[]; classes: SchoolClass[]; requests: SchoolRequest[]; transactions: Transaction[]; users: StaffUser[]; addStudent: (v: Pick<StudentForm,"name"|"gender"|"classId"|"guardian"|"guardianEmail"|"phone">) => Promise<boolean>; updateStudent: (id: string, v: StudentForm) => Promise<boolean>; addClass: (v: Pick<SchoolClass,"name"|"level"|"teacher">) => Promise<boolean>; updateClass: (id: string, v: Pick<SchoolClass,"name"|"level"|"teacher">) => Promise<boolean>; deleteClass: (id: string) => Promise<boolean>; addRequest: (v: Pick<SchoolRequest,"subject"|"details"|"category"|"amount"|"currency">) => Promise<boolean>; decideRequest:(id:string,a:boolean)=>Promise<boolean>; addTransaction:(v:Omit<Transaction,"id"|"status"|"date">)=>Promise<boolean>; decideTransaction:(id:string,a:boolean)=>Promise<boolean>; addUser:(v:Pick<StaffUser,"name"|"email"|"role">)=>void; toggleUser:(id:string)=>void };
const C = createContext<Store|null>(null);
export function Providers({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [data, setData] = useState({ role: "direction" as Role, name: "", students: [] as Student[], classes: [] as SchoolClass[], requests: [] as SchoolRequest[], transactions: [] as Transaction[], users: [] as StaffUser[] });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [balanceModalOpen, setBalanceModalOpen] = useState(false);
  const mutationInFlight = useRef(false);
  const publicPage = ["/connexion", "/nouveau-mot-de-passe", "/"].includes(path);
  async function load() {
    const response = await fetch("/api/store", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setData(result); setLoaded(true);
  }
  useEffect(() => { if (!publicPage) { setLoaded(false); setError(""); load().catch(e => setError(e.message)); } }, [path, publicPage]);
  async function mutate(action: string, payload: object): Promise<boolean> {
    if (mutationInFlight.current) return false;
    mutationInFlight.current = true;
    setError("");
    try {
      const response = await fetch("/api/store", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action === "decideRequest" || action === "decideTransaction") {
        setData(current => ({ ...current,
          requests: action === "decideRequest" ? current.requests.map(item => item.id === (payload as { id: string }).id ? { ...item, status: (payload as { approved: boolean }).approved ? "approved" : "rejected" } : item) : current.requests,
          transactions: action === "decideTransaction" ? current.transactions.map(item => item.id === (payload as { id: string }).id ? { ...item, status: (payload as { approved: boolean }).approved ? "approved" : "rejected" } : item) : current.transactions
        }));
      }
      if (result.warning) setError(result.warning);
      await load().catch(() => setError(result.warning || "Enregistrement effectué. Actualisez la page pour voir les dernières données."));
      return true;
    } catch(e) {
      if (e instanceof Error && e.name === "AbortError") {
        setError("");
        return false;
      }
      const message = e instanceof Error ? e.message : "Opération impossible.";
      if (/solde disponible|solde insuffisant/i.test(message)) {
        setError("");
        setBalanceModalOpen(true);
      } else setError(message);
      return false;
    } finally {
      mutationInFlight.current = false;
    }
  }
  const value: Store = { ...data, setRole: () => {}, refresh: load, addStudent: value => mutate("addStudent", { value }), updateStudent: (id,value) => mutate("updateStudent", { id,value }), addClass: value => mutate("addClass", { value }), updateClass: (id,value) => mutate("updateClass", { id,value }), deleteClass: id => mutate("deleteClass", { id }), addRequest: value => mutate("addRequest", { value }), decideRequest: (id,approved) => mutate("decideRequest", { id,approved }), addTransaction: value => mutate("addTransaction", { value }), decideTransaction: (id,approved) => mutate("decideTransaction", { id,approved }), addUser: () => setError("Utilisez la page Utilisateurs."), toggleUser: () => setError("Modification du statut indisponible.") };
  const denied = loaded && ((path.startsWith("/direction") && path !== "/direction/eleves" && data.role === "finance") || (path.startsWith("/finance") && data.role === "direction") || (["/utilisateurs", "/validations"].includes(path) && data.role !== "principal_admin"));
  return <C.Provider value={value}>{error && <p role="alert">{error}</p>}{publicPage ? children : denied ? <p>Accès refusé pour votre rôle.</p> : loaded ? children : <p>Chargement des données…</p>}{balanceModalOpen && <Modal title="Solde insuffisant" text="Le montant demandé dépasse le solde disponible dans cette devise. Réduisez le montant ou attendez de nouvelles entrées approuvées." onClose={() => setBalanceModalOpen(false)}><div className="form-actions"><button className="btn primary" onClick={() => setBalanceModalOpen(false)}>Compris</button></div></Modal>}</C.Provider>;
}
export function useStore() { const value = useContext(C); if (!value) throw new Error("Store unavailable"); return value; }
