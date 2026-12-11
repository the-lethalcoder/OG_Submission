export type SubmissionSourceType = "r2" | "youtube" | "drive";

export const ALL_SOURCE_TYPES: SubmissionSourceType[] = ["r2", "youtube", "drive"];

export function parseAllowedSources(raw: string | null | undefined): SubmissionSourceType[] {
  if (!raw) return ["r2", "youtube", "drive"];
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is SubmissionSourceType =>
      s === "r2" || s === "youtube" || s === "drive"
    );
  return parts.length > 0 ? Array.from(new Set(parts)) : ["r2"];
}

export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const v = url.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1]) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractGoogleDriveId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{20,60}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host !== "drive.google.com" && host !== "docs.google.com") return null;

    const idParam = url.searchParams.get("id");
    if (idParam && /^[A-Za-z0-9_-]{10,80}$/.test(idParam)) return idParam;

    const fileMatch = /\/file\/d\/([A-Za-z0-9_-]{10,80})/.exec(url.pathname);
    if (fileMatch?.[1]) return fileMatch[1];

    const openMatch = /\/d\/([A-Za-z0-9_-]{10,80})/.exec(url.pathname);
    if (openMatch?.[1]) return openMatch[1];
  } catch {
    return null;
  }
  return null;
}

/** Parses "mm:ss", "hh:mm:ss", or plain seconds into total seconds. */
export function parseDurationInput(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs > 0 ? secs : null;
  }
  const parts = trimmed.split(":").map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    const total = parts[0] * 60 + parts[1];
    return total > 0 ? total : null;
  }
  if (parts.length === 3) {
    const total = parts[0] * 3600 + parts[1] * 60 + parts[2];
    return total > 0 ? total : null;
  }
  return null;
}

/**
 * Best-effort probe of a public Google Drive video's duration (no API key required).
 */
export async function probeGoogleDriveDurationSeconds(driveId: string): Promise<number | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      `https://drive.google.com/get_video_info?docid=${encodeURIComponent(driveId)}`,
      { signal: controller.signal, redirect: "follow" }
    ).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const text = await res.text();
    const match = /(?:^|&)length_seconds=(\d+)/.exec(text);
    if (match?.[1]) {
      const secs = Number(match[1]);
      return Number.isFinite(secs) && secs > 0 ? secs : null;
    }
    return null;
  } catch {
    return null;
  }
}
