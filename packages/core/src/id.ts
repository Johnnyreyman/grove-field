export function uid(prefix = ""): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.randomUUID) {
    const id = cryptoObj.randomUUID();
    return prefix ? `${prefix}_${id.slice(0, 8)}` : id;
  }
  const raw = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}

export function slugKey(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return slug || "field";
}

export function uniqueKey(label: string, taken: Iterable<string>): string {
  const base = slugKey(label);
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const next = `${base}_${i}`;
    if (!used.has(next)) return next;
  }
  return `${base}_${uid("k")}`;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function cableCode(length = 6): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto?.getRandomValues?.(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    const n = bytes[i] || Math.floor(Math.random() * 256);
    out += CODE_ALPHABET[n % CODE_ALPHABET.length];
  }
  return out;
}

export function nowIso(date = new Date()): string {
  return date.toISOString();
}

export function formatWhen(iso: string, date = new Date(iso)): string {
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function elapsedMs(startedAt: string, finishedAt?: string | null, now = Date.now()): number {
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, end - start);
}
