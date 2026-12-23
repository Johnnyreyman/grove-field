import { formatDate, formatDuration, formatTime } from "./id.ts";
import type { Profile } from "./types.ts";

const TOKEN = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export interface Rendered {
  text: string;
  missing: string[];
}

export interface TemplatePart {
  text: string;
  /** Present when this part came from a {{token}}. */
  key?: string;
  /** Rendered value; empty when the token had no value. */
  value?: string;
  missing?: boolean;
}

/**
 * Split a template into text and token parts without losing which value came
 * from which field. Used where individual field values must be actionable.
 */
export function templateParts(
  template: string,
  vars: Record<string, string>,
  missingAs = "",
): TemplatePart[] {
  if (!template) return [];
  const parts: TemplatePart[] = [];
  let last = 0;
  for (const match of template.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: template.slice(last, index) });
    const key = match[1] ?? "";
    const value = vars[key];
    if (value == null || value === "") {
      parts.push({ text: missingAs, key, value: "", missing: true });
    } else {
      parts.push({ text: value, key, value });
    }
    last = index + match[0].length;
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}

export function templateKeys(template: string): string[] {
  const keys: string[] = [];
  if (!template) return keys;
  for (const match of template.matchAll(TOKEN)) {
    const key = match[1];
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

export function builtinVars(
  profile: Pick<Profile, "name" | "jobType">,
  at: Date,
  startedAt?: Date,
): Record<string, string> {
  const elapsed = startedAt ? formatDuration(at.getTime() - startedAt.getTime()) : "0s";
  return {
    date: formatDate(at),
    time: formatTime(at),
    datetime: `${formatDate(at)}, ${formatTime(at)}`,
    profile: profile.name,
    job: profile.jobType,
    elapsed,
  };
}

export const BUILTIN_KEYS = ["date", "time", "datetime", "profile", "job", "elapsed"];

export function renderTemplate(
  template: string,
  vars: Record<string, string>,
  missingAs = "",
): Rendered {
  if (!template) return { text: "", missing: [] };
  const missing: string[] = [];
  const text = template.replace(TOKEN, (_all, key: string) => {
    const value = vars[key];
    if (value == null || value === "") {
      missing.push(key);
      return missingAs;
    }
    return value;
  });
  return { text: text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), missing };
}

export function exampleVars(profile: Profile): Record<string, string> {
  const vars: Record<string, string> = {
    ...builtinVars(profile, new Date()),
  };
  for (const node of profile.nodes) {
    for (const field of node.fields) {
      if (vars[field.key]) continue;
      vars[field.key] = field.placeholder?.trim() || sampleFor(field.type, field.label, field.options);
    }
  }
  return vars;
}

function sampleFor(type: string, label: string, options?: string[]): string {
  if (type === "yesno") return "Yes";
  if (type === "choice" && options?.length) return options[0] ?? label;
  if (type === "number") return "1";
  if (type === "date") return formatDate(new Date());
  if (type === "time") return formatTime(new Date());
  if (type === "longtext") return `${label} details`;
  return label;
}
