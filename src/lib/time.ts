export const DEFAULT_TIMEZONE = "Asia/Dhaka";

export const TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "Asia/Dhaka", label: "Asia/Dhaka (GMT+6)" },
  { value: "UTC", label: "UTC (GMT+0)" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata (GMT+5:30)" },
  { value: "Asia/Karachi", label: "Asia/Karachi (GMT+5)" },
  { value: "Asia/Bangkok", label: "Asia/Bangkok (GMT+7)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (GMT+8)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (GMT+9)" },
  { value: "Asia/Dubai", label: "Asia/Dubai (GMT+4)" },
  { value: "Europe/London", label: "Europe/London (UK)" },
  { value: "Europe/Berlin", label: "Europe/Berlin (CET)" },
  { value: "America/New_York", label: "America/New_York (ET)" },
  { value: "America/Chicago", label: "America/Chicago (CT)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (PT)" },
  { value: "Australia/Sydney", label: "Australia/Sydney (AET)" },
];

export function isValidTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getTimeZoneShortOffset(
  timeZone: string = DEFAULT_TIMEZONE,
  date: Date = new Date()
): string {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    if (tzPart) return tzPart === "GMT" ? "GMT+0" : tzPart;
  } catch {
    // Fallback below
  }
  return safeTz;
}

function getZonedParts(date: Date, timeZone: string): Record<string, string> {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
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
  if (map.hour === "24") map.hour = "00";
  return map;
}

/**
 * Formats any ISO/Date timestamp in the requested IANA timezone.
 * Example: "2026-12-11 20:05:12 GMT+6"
 */
export function formatInTimeZone(
  input: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (!input) return "—";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "—";

  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const map = getZonedParts(date, safeTz);
  const offsetLabel = getTimeZoneShortOffset(safeTz, date);
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} ${offsetLabel}`;
}

/**
 * Converts a datetime-local string ("YYYY-MM-DDTHH:mm") interpreted in `timeZone` to a UTC ISO string.
 */
export function zonedLocalToIso(
  localValue: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string | null {
  if (!localValue || !localValue.trim()) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    localValue.trim()
  );
  if (!match) return null;

  const [, y, m, d, hh, mm, ss] = match;
  const targetUtcMs = Date.UTC(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss || "0")
  );
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;

  let candidateMs = targetUtcMs;
  for (let pass = 0; pass < 2; pass += 1) {
    const p = getZonedParts(new Date(candidateMs), safeTz);
    const renderedMs = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
      Number(p.second)
    );
    candidateMs += targetUtcMs - renderedMs;
  }

  return new Date(candidateMs).toISOString();
}

/**
 * Converts an ISO/Date timestamp into "YYYY-MM-DDTHH:mm" in `timeZone` for datetime-local inputs.
 */
export function isoToZonedLocalInput(
  input: string | Date | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (!input) return "";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";

  const map = getZonedParts(date, timeZone);
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

export function formatGmt6(input: string | Date | null | undefined): string {
  return formatInTimeZone(input, DEFAULT_TIMEZONE);
}

export function gmt6LocalToIso(localValue: string | null | undefined): string | null {
  return zonedLocalToIso(localValue, DEFAULT_TIMEZONE);
}

export function isoToGmt6LocalInput(input: string | Date | null | undefined): string {
  return isoToZonedLocalInput(input, DEFAULT_TIMEZONE);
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
