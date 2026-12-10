export const currencies = ["USD", "CDF"] as const;
export type Currency = typeof currencies[number];

export function isCurrency(value: unknown): value is Currency {
  return value === "USD" || value === "CDF";
}

export type Role = "principal_admin" | "finance" | "direction";
export type RequestStatus = "pending_admin" | "approved" | "rejected";
export const studentStatuses = ["Actif", "Inactif", "Partant", "Abandon"] as const;
export type StudentStatus = typeof studentStatuses[number];

export type Student = { id: string; registrationNumber?: string | null; enrolledAt?: string; name: string; gender: "F" | "M"; className: string; guardian: string; guardianEmail?: string; phone: string; status: StudentStatus };
export type StudentForm = { registrationNumber: string; enrolledAt: string; name: string; gender: "F" | "M"; classId: string; guardian: string; guardianEmail: string; phone: string; status: StudentStatus };
export const classLevels = ["Crèche", "Maternelle", "Primaire", "Secondaire", "Humanité"] as const;
export const studentFeeLevels = ["Maternelle", "Primaire", "Secondaire", "Humanité"] as const;
export type StudentFeeLevel = typeof studentFeeLevels[number];

export type SchoolClass = { id: string; name: string; level: string; teacher: string; students: number; capacity: number | null };
export type SchoolRequest = { id: string; subject: string; details: string; category: string; amount: number | null; currency?: Currency | null; status: RequestStatus; requestedBy: string; createdAt: string };
export type Transaction = { studentId?: string | null; installments?: { number: number; amount: number }[]; id: string; label: string; category: string; amount: number; currency?: Currency | null; kind: "income" | "expense"; status: "pending" | "approved" | "rejected"; date: string };
export type StaffUser = { id: string; name: string; email: string; role: Role; active: boolean };
