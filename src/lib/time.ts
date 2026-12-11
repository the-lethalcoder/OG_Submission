const GMT6_TIMEZONE = "Asia/Dhaka";

/**
 * Formats any ISO/Date timestamp explicitly in GMT+6 (Asia/Dhaka).
 * Example: "2026-12-11 20:05:12 GMT+6"
 */
export function formatGmt6(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "—";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: GMT6_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second} GMT+6`;
}

/**
 * Converts a GMT+6 datetime-local input value ("YYYY-MM-DDTHH:mm") to an ISO UTC string.
 */
export function gmt6LocalToIso(localValue: string | null | undefined): string | null {
  if (!localValue || !localValue.trim()) return null;
  const trimmed = localValue.trim();
  const normalized = trimmed.length === 16 ? `${trimmed}:00+06:00` : `${trimmed}+06:00`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * Converts an ISO/Date timestamp into "YYYY-MM-DDTHH:mm" in GMT+6 for datetime-local inputs.
 */
export function isoToGmt6LocalInput(input: string | Date | null | undefined): string {
  if (!input) return "";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: GMT6_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

/**
 * Computes human-readable delta between submission timestamp and sprint deadline.
 */
export function getTimingStatus(
  submittedAt: string | Date | null | undefined,
  deadlineAt: string | Date | null | undefined
): { label: string; state: "missing" | "submitted" | "on_time" | "late" } {
  if (!submittedAt) {
    return { label: "Not submitted", state: "missing" };
  }
  if (!deadlineAt) {
    return { label: "Submitted", state: "submitted" };
  }
  const subMs = new Date(submittedAt).getTime();
  const deadMs = new Date(deadlineAt).getTime();
  const diffSec = Math.round((subMs - deadMs) / 1000);

  if (diffSec <= 0) {
    const absMin = Math.floor(Math.abs(diffSec) / 60);
    if (absMin < 60) return { label: `On time (${absMin}m early)`, state: "on_time" };
    const hrs = Math.floor(absMin / 60);
    return { label: `On time (${hrs}h ${absMin % 60}m early)`, state: "on_time" };
  }

  const lateMin = Math.ceil(diffSec / 60);
  if (lateMin < 60) return { label: `Late by ${lateMin}m`, state: "late" };
  const hrs = Math.floor(lateMin / 60);
  return { label: `Late by ${hrs}h ${lateMin % 60}m`, state: "late" };
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number | string | null | undefined): string {
  const num = typeof bytes === "string" ? Number(bytes) : bytes ?? 0;
  if (!num || Number.isNaN(num)) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = num;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
