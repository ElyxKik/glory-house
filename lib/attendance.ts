export const attendanceLabels = {
  present: "Présent",
  absent: "Absent",
  sick: "Malade"
} as const;

export type AttendanceStatus = keyof typeof attendanceLabels;

export type AttendanceStudent = {
  id: string;
  name: string;
  status: AttendanceStatus | null;
};

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return value === "present" || value === "absent" || value === "sick";
}
