import { migrateProfiles } from "./tree.ts";
import type { Bundle, Library, Profile, Run, Tombstone } from "./types.ts";

export interface ParsedGroveFile {
  profiles: Profile[];
  runs: Run[];
  tombstones: Tombstone[];
}

function isProfile(value: unknown): value is Profile {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<Profile>;
  return typeof record.id === "string" && typeof record.name === "string" && Array.isArray(record.nodes);
}

function isRun(value: unknown): value is Run {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<Run>;
  return typeof record.id === "string" && typeof record.profileId === "string" && Array.isArray(record.path);
}

export function parseGroveFile(data: unknown): ParsedGroveFile {
  if (Array.isArray(data)) {
    return { profiles: migrateProfiles(data.filter(isProfile)), runs: [], tombstones: [] };
  }
  if (!data || typeof data !== "object") {
    throw new Error("That file isn’t a Grove tree.");
  }
  const record = data as {
    profile?: Profile;
    profiles?: Profile[];
    runs?: Run[];
    tombstones?: Tombstone[];
  };
  if (isProfile(record)) return { profiles: migrateProfiles([record]), runs: [], tombstones: [] };
  if (isProfile(record.profile)) {
    return { profiles: migrateProfiles([record.profile]), runs: [], tombstones: [] };
  }
  const profiles = migrateProfiles(Array.isArray(record.profiles) ? record.profiles.filter(isProfile) : []);
  const runs = Array.isArray(record.runs) ? record.runs.filter(isRun) : [];
  const tombstones = Array.isArray(record.tombstones)
    ? record.tombstones.filter((item): item is Tombstone => !!item && typeof item.id === "string")
    : [];
  if (!profiles.length && !runs.length) {
    throw new Error("That file doesn’t contain a Grove tree or any notes.");
  }
  return { profiles, runs, tombstones };
}

export interface GroveConfig {
  format: "grove-config";
  formatVersion: 1;
  exportedAt: string;
  name: string;
  profile: Profile;
  profiles?: Profile[];
}

export function groveConfig(profile: Profile, at = new Date()): GroveConfig {
  return {
    format: "grove-config",
    formatVersion: 1,
    exportedAt: at.toISOString(),
    name: profile.name,
    profile,
  };
}

export function bundleOf(profiles: Profile[], runs: Run[] = [], tombstones: Tombstone[] = []): Bundle {
  return {
    format: "grove-bundle",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    profiles,
    runs,
    tombstones,
  };
}

export function libraryFileName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${slug || "tree"}.grove.json`;
}
