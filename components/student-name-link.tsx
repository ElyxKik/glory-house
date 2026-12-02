import Link from "next/link";

export function StudentNameLink({ id, name }: { id: string; name: string }) {
  return <Link className="student-name-link" href={`/eleves/${encodeURIComponent(id)}`}>{name}</Link>;
}

export function PaymentLabel({ label, studentId }: { label: string; studentId?: string | null }) {
  if (!studentId) return <>{label}</>;
  const marker = ` [${studentId}] — `;
  const index = label.indexOf(marker);
  if (index < 0) return <StudentNameLink id={studentId} name={label}/>;
  return <><StudentNameLink id={studentId} name={label.slice(0, index)}/> — {label.slice(index + marker.length)}</>;
}
