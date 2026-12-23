export const FORMAT_VERSION = 1 as const;

/** Reserved form-field name for the finished notes in Walk the form. */
export const NOTES_FORM_FIELD = "__grove_notes__";

export type FieldType = "text" | "longtext" | "number" | "choice" | "yesno" | "date" | "time" | "fieldkit";

/** Values FieldKit can hand to a Grove walk when it opens from a ticket. */
export type FieldKitKey = "ticket" | "customer" | "email" | "phone" | "title" | "description";

export interface FieldKitTicketRef {
  id: string | number;
  title?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  description?: string;
}

export const FIELD_KIT_SOURCES: { id: FieldKitKey; label: string; placeholder: string }[] = [
  { id: "ticket", label: "Ticket number", placeholder: "44128" },
  { id: "customer", label: "Customer name", placeholder: "Ada Ruiz" },
  { id: "email", label: "Customer email", placeholder: "ada@example.com" },
  { id: "phone", label: "Customer phone", placeholder: "555-0100" },
  { id: "title", label: "Ticket title", placeholder: "Printer not working" },
  { id: "description", label: "Ticket description", placeholder: "Customer reported a paper jam" },
];

export type Handoff = "none" | "clipboard" | "autofill" | "both";

export type StepKind = "step" | "finish";

export interface FieldDef {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  placeholder?: string;
  help?: string;
  options?: string[];
  /** Include this field in the walking form. Older string values are treated as checked. */
  formField?: boolean | string;
  /** FieldKit value to pull into this field when a walk opens from a ticket. */
  fieldKit?: FieldKitKey;
  keyTouched?: boolean;
}

export interface ExitDef {
  id: string;
  label: string;
  targetId: string | null;
  /** Added to the notes when this branch is taken. */
  noteLine?: string;
}

export interface AutofillMapping {
  id: string;
  formField: string;
  template: string;
  label?: string;
}

export interface PhotoDef {
  enabled: boolean;
  required: boolean;
  /** When true, the finished notes mention the saved photo filename. Off by default. */
  note?: boolean;
  /** Filename without extension. Blank uses the step title. Supports {{fields}} and {{title}}. */
  filename: string;
}

export interface StepNode {
  id: string;
  title: string;
  kind: StepKind;
  instructions: string;
  x: number;
  y: number;
  photo?: PhotoDef;
  /** Line contributed to the finished notes when the step is completed. */
  noteLine: string;
  handoff: Handoff;
  /** Clipboard text. Falls back to the note line when blank. */
  clipboardTemplate: string;
  clipboardLabel: string;
  fields: FieldDef[];
  /** Extra composed form values, in addition to fields that name a form field. */
  mappings: AutofillMapping[];
  exits: ExitDef[];
}

export interface Profile {
  format: "grove-profile";
  formatVersion: typeof FORMAT_VERSION;
  id: string;
  name: string;
  jobType: string;
  summary: string;
  accent: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  rootId: string;
  nodes: StepNode[];
  /** Ordered form-field names used by Walk the form. Unlisted names follow walk order. */
  formOrder?: string[];
  /** Include the finished notes as a value in Walk the form. */
  notesInForm?: boolean;
  /** Legacy checked form fields were promoted to fill steps once. */
  handoffMigrated?: boolean;
  sample?: boolean;
}

export interface Tombstone {
  id: string;
  revision: number;
  deletedAt: string;
}

export interface RunAnswer {
  stepId: string;
  stepTitle: string;
  fields: Record<string, string>;
  fieldLabels: Record<string, string>;
  exitId: string | null;
  exitLabel: string | null;
  at: string;
  /** Milliseconds spent on this step, from the previous step (or the start) until this one was completed. */
  stepMs?: number;
  noteText: string;
  clipboardText: string | null;
  clipboardLabel: string | null;
  autofill: AutofillEntry[];
}

export interface AutofillEntry {
  formField: string;
  value: string;
  label: string;
  stepId: string;
  stepTitle: string;
}

export interface FilledEntry {
  stepId: string;
  stepTitle: string;
  /** Position of the answered step in the run, so summaries can group repeats correctly. */
  stepIndex?: number;
  label: string;
  value: string;
  kind: "field" | "branch";
  ms: number;
  time: string;
}

export interface SummarySection {
  stepId: string;
  stepTitle: string;
  time: string;
  entries: FilledEntry[];
}

export interface CompiledNotes {
  title: string;
  profileName: string;
  jobType: string;
  startedAt: string;
  finishedAt: string;
  elapsedMs: number;
  elapsed: string;
  steps: { stepId: string; stepTitle: string; ms: number; label: string }[];
  filled: FilledEntry[];
  blocks: { stepId: string; stepTitle: string; text: string }[];
  text: string;
  clipboardBlocks: { stepId: string; stepTitle: string; label: string; text: string }[];
  autofill: AutofillEntry[];
  formSheet: string;
}

export interface Run {
  format: "grove-run";
  formatVersion: typeof FORMAT_VERSION;
  id: string;
  profileId: string;
  profileName: string;
  jobType: string;
  accent: string;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  deviceName: string;
  path: RunAnswer[];
  notes: CompiledNotes | null;
  photos?: { stepId: string; name: string }[];
}

export interface Library {
  format: "grove-library";
  formatVersion: typeof FORMAT_VERSION;
  deviceId: string;
  deviceName: string;
  profiles: Profile[];
  tombstones: Tombstone[];
  runs: Run[];
  /** Set after the first-run sample is offered, so deleting it stays deleted. */
  seeded?: boolean;
}

export interface Bundle {
  format: "grove-bundle";
  formatVersion: typeof FORMAT_VERSION;
  exportedAt: string;
  profiles: Profile[];
  runs: Run[];
  tombstones?: Tombstone[];
}

export interface Issue {
  level: "error" | "warning";
  nodeId?: string;
  message: string;
}

export const ACCENTS = [
  { id: "pine", hex: "#1e6b45", ink: "#143d2c" },
  { id: "copper", hex: "#b5683a", ink: "#6e3b1e" },
  { id: "ink", hex: "#2c4c7c", ink: "#1b2e4d" },
  { id: "plum", hex: "#6d3d6a", ink: "#3f2340" },
  { id: "ochre", hex: "#a7842f", ink: "#5c4814" },
  { id: "slate", hex: "#3e5c58", ink: "#243633" },
] as const;

export function accentInk(hex: string): string {
  return ACCENTS.find((a) => a.hex === hex)?.ink ?? "#143d2c";
}
