import {
  applyStudioSync,
  currentStep,
  fieldKitValue,
  migrateProfiles,
  nowIso,
  parseGroveFile,
  popStep,
  recordStep,
  sampleServiceProfile,
  startRun,
  uid,
  upsertProfile,
  upsertRun,
} from "@grove/core";
import type { Library, Profile, Run, Tombstone } from "@grove/core";
import type { GroveHostTicket } from "./host.ts";

const KEY = "grove.field.v1";

export type View = "home" | "run" | "notes" | "history" | "sync";

export interface FieldData {
  deviceId: string;
  deviceName: string;
  profiles: Profile[];
  tombstones: Tombstone[];
  runs: Run[];
  activeRunId: string | null;
  draft: Record<string, string>;
  hostPrefill: Record<string, string>;
  photoNotes: Record<string, boolean>;
  cableCode: string;
  cableOrigin: string;
  lastSync: string | null;
  lastMessage: string;
}

type Listener = () => void;

function blank(): FieldData {
  return {
    deviceId: uid("phone"),
    deviceName: "Phone",
    profiles: [],
    tombstones: [],
    runs: [],
    activeRunId: null,
    draft: {},
    hostPrefill: {},
    photoNotes: {},
    cableCode: "",
    cableOrigin: "http://127.0.0.1:17420",
    lastSync: null,
    lastMessage: "",
  };
}

function load(): FieldData {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "");
    return { ...blank(), ...parsed, profiles: parsed.profiles ?? [], runs: parsed.runs ?? [], tombstones: parsed.tombstones ?? [] };
  } catch {
    return blank();
  }
}

class FieldStore {
  data = blank();
  view: View = "home";
  walkIndex: number | null = null;
  toast = "";
  private toastTimer = 0;
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private persist() {
    localStorage.setItem(KEY, JSON.stringify(this.data));
    this.emit();
  }

  boot() {
    this.data = load();
    const profiles = migrateProfiles(this.data.profiles);
    if (profiles.some((profile, index) => profile !== this.data.profiles[index])) {
      this.data = { ...this.data, profiles };
      localStorage.setItem(KEY, JSON.stringify(this.data));
    }
    const params = new URLSearchParams(location.search);
    const cable = params.get("cable");
    if (cable) {
      this.data.cableCode = cable.toUpperCase();
      this.data.cableOrigin = `${location.protocol}//${location.hostname}:17420`;
      const url = new URL(location.href);
      url.searchParams.delete("cable");
      history.replaceState({}, "", url.pathname + url.search + url.hash);
      this.persist();
      this.view = "sync";
      this.sync().catch(() => {});
      return;
    }
    this.emit();
  }

  show(view: View) {
    this.view = view;
    this.walkIndex = null;
    this.emit();
  }

  ping(message: string) {
    this.toast = message;
    this.emit();
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast = "";
      this.emit();
    }, 1600);
  }

  profile(): Profile | null {
    const run = this.run();
    if (!run) return this.data.profiles[0] ?? null;
    return this.data.profiles.find((item) => item.id === run.profileId) ?? null;
  }

  run(): Run | null {
    return this.data.runs.find((item) => item.id === this.data.activeRunId) ?? null;
  }

  setDraft(key: string, value: string) {
    this.data.draft = { ...this.data.draft, [key]: value };
    this.persist();
  }

  setName(name: string) {
    this.data.deviceName = name.trim() || "Phone";
    this.persist();
  }

  setCable(code: string, origin?: string) {
    this.data.cableCode = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (origin) this.data.cableOrigin = origin;
    this.persist();
  }

  loadSample() {
    const sample = sampleServiceProfile();
    this.data.profiles = upsertProfile({ format: "grove-library", formatVersion: 1, deviceId: this.data.deviceId, deviceName: this.data.deviceName, profiles: this.data.profiles, tombstones: this.data.tombstones, runs: this.data.runs }, sample).profiles;
    this.data.lastMessage = "Sample tree is on this phone. Sync will replace it if Studio has a newer copy.";
    this.persist();
  }

  /** FieldKit host mode: seed a usable tree and prefill fields from the open ticket. */
  useHostTicket(ticket: GroveHostTicket) {
    if (!this.data.profiles.length) this.loadSample();
    const profile = this.data.profiles[0];
    const draft: Record<string, string> = {};
    for (const node of profile?.nodes ?? []) {
      for (const field of node.fields) {
        if (field.fieldKit) {
          draft[field.key] = fieldKitValue(ticket, field.fieldKit);
          continue;
        }
        // Older trees did not name a FieldKit source; keep the key-based guess.
        const key = field.key.toLowerCase();
        if (/ticket|reference|ref/.test(key)) draft[field.key] = String(ticket.id ?? "");
        else if (/customer|client|name/.test(key)) draft[field.key] = ticket.customer_name || "";
        else if (/email/.test(key)) draft[field.key] = ticket.customer_email || "";
        else if (/phone/.test(key)) draft[field.key] = ticket.customer_phone || "";
      }
    }
    const prefill = Object.fromEntries(Object.entries(draft).filter(([, value]) => !!value));
    this.data.hostPrefill = prefill;
    this.data.draft = { ...prefill };
    this.data.lastMessage = `Linked to FieldKit ticket #${ticket.id}. Import a Grove config to use your own tree.`;
    this.persist();
  }

  start(profileId: string) {
    const profile = this.data.profiles.find((item) => item.id === profileId);
    if (!profile) return;
    const existing = this.data.runs.find((run) => run.profileId === profileId && !run.finishedAt);
    if (existing) {
      this.data.activeRunId = existing.id;
      this.data.draft = { ...this.data.hostPrefill };
      this.view = "run";
      this.persist();
      return;
    }
    const run = startRun(profile, this.data.deviceName);
    this.data.runs = [run, ...this.data.runs];
    this.data.activeRunId = run.id;
    this.data.draft = { ...this.data.hostPrefill };
    this.view = "run";
    this.persist();
  }

  openRun(id: string) {
    const run = this.data.runs.find((item) => item.id === id);
    if (!run) return;
    this.data.activeRunId = id;
    this.view = run.finishedAt ? "notes" : "run";
    this.persist();
  }

  savePhoto(stepId: string, name: string) {
    const run = this.run();
    if (!run) return;
    const photos = (run.photos ?? []).filter((item) => item.stepId !== stepId);
    photos.push({ stepId, name });
    const next = { ...run, photos, updatedAt: new Date().toISOString() };
    this.data.runs = this.data.runs.map((item) => (item.id === run.id ? next : item));
    this.persist();
  }

  photoName(stepId: string): string | null {
    return this.run()?.photos?.find((item) => item.stepId === stepId)?.name ?? null;
  }

  photoNote(stepId: string, fallback = false): boolean {
    const saved = this.data.photoNotes[stepId];
    return saved == null ? fallback : saved;
  }

  setPhotoNote(stepId: string, include: boolean) {
    this.data.photoNotes = { ...this.data.photoNotes, [stepId]: include };
    this.persist();
  }

  advance(exitId: string | null): { error: string } | { clipboard: string | null } {
    const profile = this.profile();
    const run = this.run();
    if (!profile || !run) return { error: "This walk is missing its tree." };
    const step = currentStep(profile, run);
    const takenPhoto = step?.photo?.enabled ? this.photoName(step.id) : null;
    if (step?.photo?.enabled && step.photo.required && !takenPhoto) {
      return { error: "Take the photo for this step before continuing." };
    }
    const mentionPhoto = step?.photo?.enabled && this.photoNote(step.id, !!step.photo?.note);
    const photoName = mentionPhoto ? takenPhoto : null;
    const result = recordStep(profile, run, this.data.draft, exitId, new Date(), photoName);
    if (!result.ok) return { error: result.error };
    this.data.runs = this.data.runs.map((item) => (item.id === result.run.id ? result.run : item));
    const usedKeys = new Set((step?.fields ?? []).map((field) => field.key));
    this.data.draft = Object.fromEntries(
      Object.entries(this.data.draft).filter(([key]) => !usedKeys.has(key))
    );
    this.view = result.done ? "notes" : "run";
    this.persist();
    return { clipboard: result.run.path.at(-1)?.clipboardText ?? null };
  }

  emitPublic() {
    this.emit();
  }

  back() {
    const run = this.run();
    if (!run || run.path.length === 0) {
      this.view = "home";
      this.emit();
      return;
    }
    const last = run.path[run.path.length - 1];
    const next = popStep(run);
    this.data.runs = this.data.runs.map((item) => item.id === next.id ? next : item);
    this.data.draft = { ...(last?.fields ?? {}) };
    this.view = "run";
    this.persist();
  }

  leave() {
    this.view = "home";
    this.walkIndex = null;
    this.emit();
  }

  async sync() {
    if (!this.data.cableCode) {
      this.data.lastMessage = "Enter the cable code shown in Grove Studio.";
      this.persist();
      return;
    }
    const origin = this.data.cableOrigin.replace(/\/$/, "");
    let response: Response;
    try {
      response = await fetch(`${origin}/v1/sync`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-grove-code": this.data.cableCode,
          "x-grove-device": this.data.deviceName,
        },
        body: JSON.stringify({
          code: this.data.cableCode,
          device: { id: this.data.deviceId, name: this.data.deviceName, role: "field" },
          profiles: this.data.profiles,
          runs: this.data.runs,
          tombstones: [],
        }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      this.data.lastMessage = "Can’t reach Grove Studio. Plug in the cable, keep Studio open, and check the code.";
      this.persist();
      return;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.ok) {
      this.data.lastMessage = body.error || "Studio refused the sync.";
      this.persist();
      return;
    }
    const merged = applyStudioSync(this.data, body);
    const active = this.data.runs.find((item) => item.id === this.data.activeRunId);
    this.data.profiles = merged.profiles;
    this.data.runs = merged.runs;
    this.data.tombstones = merged.tombstones;
    this.data.lastSync = nowIso();
    this.data.lastMessage = `Synced with ${body.studio?.name || "Grove Studio"}. ${merged.profiles.length} tree${merged.profiles.length === 1 ? "" : "s"} on this phone.`;
    if (active && !active.finishedAt && !merged.profiles.some((item) => item.id === active.profileId)) {
      this.data.activeRunId = null;
      this.view = "home";
    }
    this.persist();
    if (this.view === "sync" && merged.profiles.length) this.view = "home";
    this.emit();
  }

  importJson(data: unknown) {
    const parsed = parseGroveFile(data);
    let library: Library = {
      format: "grove-library",
      formatVersion: 1,
      deviceId: this.data.deviceId,
      deviceName: this.data.deviceName,
      profiles: this.data.profiles,
      tombstones: this.data.tombstones,
      runs: this.data.runs,
    };
    for (const profile of parsed.profiles) library = upsertProfile(library, profile);
    for (const run of parsed.runs) library = upsertRun(library, run);
    this.data.profiles = library.profiles;
    this.data.runs = library.runs;
    this.data.tombstones = library.tombstones;
    this.data.lastMessage = `Imported ${parsed.profiles.length} tree${parsed.profiles.length === 1 ? "" : "s"}.`;
    this.view = "home";
    this.persist();
  }

  exportPayload() {
    return {
      format: "grove-bundle",
      formatVersion: 1,
      exportedAt: nowIso(),
      profiles: this.data.profiles,
      runs: this.data.runs,
      tombstones: this.data.tombstones,
    };
  }
}

export const field = new FieldStore();
