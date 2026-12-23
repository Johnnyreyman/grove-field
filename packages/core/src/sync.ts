import { migrateProfile, migrateProfiles, upsertProfile, upsertRun } from "./tree.ts";
import type { Library, Profile, Run, Tombstone } from "./types.ts";

export interface SyncDevice {
  id: string;
  name: string;
  role: "studio" | "field";
}

export interface FieldSyncRequest {
  code: string;
  device: SyncDevice;
  profiles: Profile[];
  runs: Run[];
  tombstones?: Tombstone[];
}

export interface SyncResponse {
  ok: true;
  studio: SyncDevice;
  profiles: Profile[];
  tombstones: Tombstone[];
  runs: Run[];
  adoptedProfiles: number;
  acceptedRuns: number;
}

export function applyFieldSync(library: Library, request: FieldSyncRequest): {
  library: Library;
  response: Omit<SyncResponse, "studio">;
} {
  let next = library;
  let adoptedProfiles = 0;
  let acceptedRuns = 0;

  for (const incoming of request.profiles ?? []) {
    if (!incoming?.id || !Array.isArray(incoming.nodes)) continue;
    const tombstone = next.tombstones.find((item) => item.id === incoming.id);
    if (tombstone && tombstone.revision >= (incoming.revision ?? 0)) continue;
    const current = next.profiles.find((item) => item.id === incoming.id);
    if (!current || (incoming.revision ?? 0) > current.revision) {
      next = upsertProfile(next, migrateProfile(incoming));
      adoptedProfiles++;
    }
  }

  for (const tombstone of request.tombstones ?? []) {
    if (!tombstone?.id) continue;
    const current = next.profiles.find((item) => item.id === tombstone.id);
    if (current && current.revision > tombstone.revision) continue;
    next = {
      ...next,
      profiles: next.profiles.filter((item) => item.id !== tombstone.id),
      tombstones: [
        ...next.tombstones.filter((item) => item.id !== tombstone.id),
        tombstone,
      ],
    };
  }

  for (const run of request.runs ?? []) {
    if (!run?.id || !Array.isArray(run.path)) continue;
    const current = next.runs.find((item) => item.id === run.id);
    if (!current || run.updatedAt > current.updatedAt) {
      next = upsertRun(next, run);
      acceptedRuns++;
    }
  }

  return {
    library: next,
    response: {
      ok: true,
      profiles: next.profiles,
      tombstones: next.tombstones,
      runs: next.runs,
      adoptedProfiles,
      acceptedRuns,
    },
  };
}

export function applyStudioSync(
  local: { profiles: Profile[]; runs: Run[]; tombstones?: Tombstone[] },
  remote: Pick<SyncResponse, "profiles" | "tombstones" | "runs">,
): { profiles: Profile[]; runs: Run[]; tombstones: Tombstone[] } {
  const tombstones = new Map<string, Tombstone>();
  for (const item of local.tombstones ?? []) tombstones.set(item.id, item);
  for (const item of remote.tombstones ?? []) {
    const prev = tombstones.get(item.id);
    if (!prev || item.revision >= prev.revision) tombstones.set(item.id, item);
  }

  const profiles = new Map<string, Profile>();
  for (const profile of local.profiles) profiles.set(profile.id, profile);
  for (const profile of remote.profiles ?? []) {
    const tombstone = tombstones.get(profile.id);
    if (tombstone && tombstone.revision >= profile.revision) {
      profiles.delete(profile.id);
      continue;
    }
    const current = profiles.get(profile.id);
    if (!current || profile.revision >= current.revision) profiles.set(profile.id, profile);
  }
  for (const [id, tombstone] of tombstones) {
    const current = profiles.get(id);
    if (current && tombstone.revision >= current.revision) profiles.delete(id);
  }

  const runs = new Map<string, Run>();
  for (const run of local.runs) runs.set(run.id, run);
  for (const run of remote.runs ?? []) {
    const current = runs.get(run.id);
    if (!current || run.updatedAt >= current.updatedAt) runs.set(run.id, run);
  }

  return {
    profiles: migrateProfiles([...profiles.values()]),
    runs: [...runs.values()].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    tombstones: [...tombstones.values()],
  };
}
