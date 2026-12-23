import { elapsedMs, formatDuration, nowIso, uid, uniqueKey } from "./id.ts";
import { estimatedNodeSize, nodeSize, NODE_WIDTH, separateNodes } from "./layout.ts";
import type { SizeOf } from "./layout.ts";
import { builtinVars, renderTemplate } from "./template.ts";
import type {
  AutofillEntry,
  CompiledNotes,
  ExitDef,
  FieldDef,
  FieldKitKey,
  FieldKitTicketRef,
  FilledEntry,
  Library,
  Profile,
  Run,
  RunAnswer,
  StepNode,
  StepKind,
  SummarySection,
} from "./types.ts";
import { FORMAT_VERSION, NOTES_FORM_FIELD } from "./types.ts";

export function nodeById(profile: Profile, id: string | null | undefined): StepNode | null {
  if (!id) return null;
  return profile.nodes.find((n) => n.id === id) ?? null;
}

export function emptyLibrary(deviceName = "Grove Studio"): Library {
  return {
    format: "grove-library",
    formatVersion: FORMAT_VERSION,
    deviceId: uid("dev"),
    deviceName,
    profiles: [],
    tombstones: [],
    runs: [],
  };
}

export function touch(profile: Profile, at = new Date()): Profile {
  return {
    ...profile,
    sample: false,
    revision: profile.revision + 1,
    updatedAt: nowIso(at),
  };
}

export function makeField(label: string, taken: Iterable<string>, partial: Partial<FieldDef> = {}): FieldDef {
  return {
    id: uid("fld"),
    key: partial.key || uniqueKey(label, taken),
    label,
    type: partial.type ?? "text",
    required: partial.required ?? false,
    placeholder: partial.placeholder ?? "",
    help: partial.help ?? "",
    options: partial.options ?? [],
    formField: partial.formField ?? false,
    fieldKit: partial.fieldKit,
    keyTouched: partial.keyTouched ?? false,
  };
}

/** Value FieldKit supplies for a field marked with a FieldKit source. */
export function fieldKitValue(ticket: FieldKitTicketRef, key: FieldKitKey): string {
  switch (key) {
    case "ticket": return String(ticket.id ?? "");
    case "customer": return ticket.customer_name || "";
    case "email": return ticket.customer_email || "";
    case "phone": return ticket.customer_phone || "";
    case "title": return ticket.title || "";
    case "description": return ticket.description || "";
  }
}

export function makeExit(label = "Next", targetId: string | null = null): ExitDef {
  return { id: uid("ex"), label, targetId, noteLine: "" };
}

/** Turns one-option-per-line editor text into clean choice options. */
export function parseChoiceOptions(text: string): string[] {
  const seen = new Set<string>();
  const options: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const option = line.trim();
    if (!option || seen.has(option)) continue;
    seen.add(option);
    options.push(option);
  }
  return options;
}

/** Only Fill form and Copy and fill steps hand values to Walk the form. */
export function fillsForm(node: Pick<StepNode, "handoff">): boolean {
  return node.handoff === "autofill" || node.handoff === "both";
}

function hasFormValues(node: StepNode): boolean {
  return node.fields.some(isFormField)
    || node.mappings.some((mapping) => !!mapping.formField.trim() && !!mapping.template.trim());
}

/**
 * Older trees walked every checked form field no matter the step handoff.
 * Promote those steps once so the checkmarks survive the stricter rule that
 * only Fill form and Copy and fill steps hand values to Walk the form.
 */
export function migrateProfile(profile: Profile): Profile {
  let next = profile;
  if (!profile.handoffMigrated) {
    next = {
      ...profile,
      handoffMigrated: true,
      nodes: profile.nodes.map((node) => {
        if (!hasFormValues(node) || fillsForm(node)) return node;
        return { ...node, handoff: node.handoff === "clipboard" ? "both" : "autofill" };
      }),
    };
  }
  // A canvas card may never sit on top of another; push overlaps apart on load.
  const separated = separateNodes(next.nodes, estimatedNodeSize);
  if (separated !== next.nodes) next = { ...next, nodes: separated };
  return next;
}

export function migrateProfiles(profiles: Profile[]): Profile[] {
  return profiles.map(migrateProfile);
}

/** A field is walked into the form when it is checked (old ID strings stay checked). */
export function isFormField(field: Pick<FieldDef, "formField">): boolean {
  const value = field.formField;
  return value === true || (typeof value === "string" && !!value.trim());
}

/** Form-field name used for a checked field when the walking form is built. */
export function formFieldName(field: Pick<FieldDef, "key" | "label">): string {
  return field.key.trim() || field.label.trim();
}

export interface WalkingFormOption {
  formField: string;
  label: string;
  stepId: string;
  stepTitle: string;
  kind: "field" | "mapping" | "notes";
}

/** Values that can appear in Walk the form, in their normal walk-tree order. */
export function walkingFormOptions(profile: Pick<Profile, "nodes" | "rootId" | "notesInForm">): WalkingFormOption[] {
  const reachable = reachableIds(profile as Profile);
  const seen = new Set<string>();
  const options: WalkingFormOption[] = [];
  const add = (option: WalkingFormOption) => {
    if (!option.formField || seen.has(option.formField)) return;
    seen.add(option.formField);
    options.push(option);
  };
  for (const node of profile.nodes) {
    if (!reachable.has(node.id) || !fillsForm(node)) continue;
    for (const field of node.fields) {
      if (!isFormField(field)) continue;
      const formField = formFieldName(field);
      add({
        formField,
        label: field.label.trim() || formField,
        stepId: node.id,
        stepTitle: node.title,
        kind: "field",
      });
    }
    for (const mapping of node.mappings) {
      if (!mapping.template.trim()) continue;
      add({
        formField: mapping.formField.trim(),
        label: mapping.label?.trim() || mapping.formField.trim(),
        stepId: node.id,
        stepTitle: node.title,
        kind: "mapping",
      });
    }
  }
  if (profile.notesInForm) {
    add({
      formField: NOTES_FORM_FIELD,
      label: "Notes",
      stepId: "",
      stepTitle: "Finished notes",
      kind: "notes",
    });
  }
  return options;
}

/** Put named values first in the saved order; everything else keeps its walk order. */
export function orderAutofill<T extends { formField: string }>(entries: T[], formOrder?: string[]): T[] {
  if (!formOrder?.length) return entries;
  const ranks = new Map(formOrder.map((name, index) => [name, index]));
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const left = ranks.get(a.entry.formField);
      const right = ranks.get(b.entry.formField);
      if (left == null && right == null) return a.index - b.index;
      if (left == null) return 1;
      if (right == null) return -1;
      return left - right || a.index - b.index;
    })
    .map(({ entry }) => entry);
}

/** Walk-form choices sorted the way Studio asked for them. */
export function orderedWalkingFormOptions(profile: Profile): WalkingFormOption[] {
  return orderAutofill(walkingFormOptions(profile), profile.formOrder);
}

export interface StepSearchHit {
  nodeId: string;
  title: string;
  detail: string;
  score: number;
  kind: StepKind;
}

/** Find steps by title, instructions, fields, branches, notes, or form-field names. */
export function searchSteps(profile: Pick<Profile, "nodes">, query: string): StepSearchHit[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [];
  const hits: StepSearchHit[] = [];
  for (const node of profile.nodes) {
    const reasons: string[] = [];
    let score = 0;
    const check = (text: string | undefined, reason: string, weight: number) => {
      if (!text?.toLocaleLowerCase().includes(term)) return;
      score += weight;
      if (!reasons.includes(reason)) reasons.push(reason);
    };
    check(node.title, "Step title", 20);
    check(node.instructions, "Instructions", 6);
    check(node.noteLine, "Note line", 5);
    check(node.clipboardTemplate, "Clipboard line", 4);
    check(node.photo?.filename, "Photo name", 3);
    for (const field of node.fields) {
      const name = field.label.trim() || field.key.trim();
      check(field.label, `Field · ${name}`, 8);
      check(field.key, `Field · ${name}`, 6);
      check(field.help, `Field · ${name}`, 3);
      check(field.placeholder, `Field · ${name}`, 2);
      check((field.options ?? []).join(" "), `Field · ${name}`, 3);
    }
    for (const exit of node.exits) {
      check(exit.label, `Branch · ${exit.label}`, 7);
      check(exit.noteLine, `Branch · ${exit.label}`, 4);
    }
    for (const mapping of node.mappings) {
      const name = mapping.label?.trim() || mapping.formField.trim();
      check(mapping.formField, `Form field · ${name}`, 6);
      check(mapping.label, `Form field · ${name}`, 6);
      check(mapping.template, `Form field · ${name}`, 4);
    }
    if (score) {
      hits.push({
        nodeId: node.id,
        title: node.title.trim() || "Untitled step",
        detail: reasons.slice(0, 3).join(" · "),
        score,
        kind: node.kind,
      });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

export function makeNode(kind: StepNode["kind"], x: number, y: number, title?: string): StepNode {
  const finish = kind === "finish";
  return {
    id: uid("step"),
    title: title ?? (finish ? "Notes ready" : "New step"),
    kind,
    instructions: finish
      ? "The notes for this path are ready to copy or walk into a form."
      : "Describe what to do here.",
    x,
    y,
    noteLine: "",
    handoff: "none",
    clipboardTemplate: "",
    clipboardLabel: finish ? "Copy notes" : "Copy line",
    photo: { enabled: false, required: false, note: false, filename: "" },
    fields: [],
    mappings: [],
    exits: finish ? [] : [makeExit("Next")],
  };
}

export function blankProfile(name: string, jobType: string, accent = "#1e6b45"): Profile {
  const start = makeNode("step", 80, 80, "Start");
  start.instructions = "Capture the details this job always needs before you branch.";
  start.fields = [
    makeField("Reference", [], {
      key: "reference",
      placeholder: "10482",
      required: true,
      formField: true,
    }),
  ];
  start.noteLine = "{{reference}}";
  start.handoff = "autofill";
  const finish = makeNode("finish", 420, 80);
  start.exits = [makeExit("Next", finish.id)];
  const at = nowIso();
  return {
    format: "grove-profile",
    formatVersion: FORMAT_VERSION,
    id: uid("prof"),
    name: name.trim() || "Untitled tree",
    jobType: jobType.trim() || "General",
    summary: "",
    accent,
    createdAt: at,
    updatedAt: at,
    revision: 1,
    rootId: start.id,
    nodes: [start, finish],
    handoffMigrated: true,
  };
}

export function cloneProfile(profile: Profile, name?: string): Profile {
  const idMap = new Map<string, string>();
  for (const node of profile.nodes) idMap.set(node.id, uid("step"));
  const nodes = profile.nodes.map((node) => ({
    ...node,
    id: idMap.get(node.id) ?? uid("step"),
    fields: node.fields.map((field) => ({ ...field, id: uid("fld"), options: [...(field.options ?? [])] })),
    mappings: node.mappings.map((mapping) => ({ ...mapping, id: uid("map") })),
    exits: node.exits.map((exit) => ({
      ...exit,
      id: uid("ex"),
      targetId: exit.targetId ? idMap.get(exit.targetId) ?? null : null,
    })),
  }));
  const at = nowIso();
  return {
    ...profile,
    id: uid("prof"),
    name: name ?? `${profile.name} copy`,
    sample: false,
    createdAt: at,
    updatedAt: at,
    revision: 1,
    rootId: idMap.get(profile.rootId) ?? nodes[0]?.id ?? "",
    nodes,
  };
}

export function deleteProfileFromLibrary(library: Library, id: string, at = new Date()): Library {
  const existing = library.profiles.find((p) => p.id === id);
  const tombstones = library.tombstones.filter((t) => t.id !== id);
  if (existing) {
    tombstones.push({
      id,
      revision: existing.revision + 1,
      deletedAt: nowIso(at),
    });
  }
  return {
    ...library,
    profiles: library.profiles.filter((p) => p.id !== id),
    tombstones,
  };
}

export function upsertProfile(library: Library, profile: Profile): Library {
  const profiles = library.profiles.some((p) => p.id === profile.id)
    ? library.profiles.map((p) => (p.id === profile.id ? profile : p))
    : [...library.profiles, profile];
  return {
    ...library,
    profiles,
    tombstones: library.tombstones.filter((t) => t.id !== profile.id),
  };
}

export function upsertRun(library: Library, run: Run): Library {
  const idx = library.runs.findIndex((r) => r.id === run.id);
  if (idx === -1) return { ...library, runs: [run, ...library.runs] };
  const current = library.runs[idx];
  if (!current) return library;
  if (current.updatedAt > run.updatedAt) return library;
  const runs = library.runs.slice();
  runs[idx] = run;
  return { ...library, runs };
}

export function reachableIds(profile: Profile): Set<string> {
  const seen = new Set<string>();
  const queue = [profile.rootId];
  const guard = profile.nodes.length + 2;
  let steps = 0;
  while (queue.length && steps < guard * 8) {
    steps++;
    const id = queue.shift();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const node = nodeById(profile, id);
    if (!node) continue;
    for (const exit of node.exits) {
      if (exit.targetId && !seen.has(exit.targetId)) queue.push(exit.targetId);
    }
  }
  return seen;
}

export interface TidySpacing {
  /** Horizontal distance between depth columns. */
  colWidth?: number;
  /** Vertical distance between cards in a column. */
  rowHeight?: number;
  /** Left padding of the first column. */
  padX?: number;
  /** Top padding of the layout. */
  padY?: number;
  /** Minimum air kept between cards when overlaps are resolved. */
  gap?: number;
}

export function tidyPositions(
  profile: Profile,
  sizeOf: SizeOf = estimatedNodeSize,
  spacing: TidySpacing = {},
): StepNode[] {
  const depth = new Map<string, number>();
  if (profile.rootId) depth.set(profile.rootId, 0);
  const limit = profile.nodes.length + 1;
  for (let pass = 0; pass < limit; pass++) {
    let changed = false;
    for (const node of profile.nodes) {
      const d = depth.get(node.id);
      if (d == null) continue;
      for (const exit of node.exits) {
        if (!exit.targetId) continue;
        const next = d + 1;
        const prev = depth.get(exit.targetId);
        if (prev == null || next > prev) {
          if (next <= limit) {
            depth.set(exit.targetId, next);
            changed = true;
          }
        }
      }
    }
    if (!changed && pass > 0) break;
  }

  const columns = new Map<number, string[]>();
  const unplaced: string[] = [];
  for (const node of profile.nodes) {
    const d = depth.get(node.id);
    if (d == null) {
      unplaced.push(node.id);
      continue;
    }
    const col = columns.get(d) ?? [];
    col.push(node.id);
    columns.set(d, col);
  }

  const pos = new Map<string, { x: number; y: number }>();
  const colWidth = spacing.colWidth ?? 320;
  const rowHeight = spacing.rowHeight ?? 168;
  const padX = spacing.padX ?? 72;
  const padY = spacing.padY ?? 64;
  for (const [d, ids] of columns) {
    const total = (ids.length - 1) * rowHeight;
    ids.forEach((id, index) => {
      pos.set(id, { x: padX + d * colWidth, y: padY + index * rowHeight - total / 4 });
    });
  }
  unplaced.forEach((id, index) => {
    pos.set(id, { x: padX, y: padY + (columns.get(0)?.length ?? 0) * rowHeight + 48 + index * rowHeight });
  });

  const placed = profile.nodes.map((node) => {
    const next = pos.get(node.id);
    return next ? { ...node, x: Math.round(next.x), y: Math.round(Math.max(24, next.y)) } : node;
  });
  // Guarantee no two cards overlap even when a card is taller than the row spacing.
  return separateNodes(placed, sizeOf, spacing.gap ?? 0);
}

/**
 * Aggressively compact: pack cards into the tightest possible arrangement,
 * eliminating as much empty canvas as possible. Cards are stacked in the
 * minimum number of columns that minimizes total bounding area, in reading
 * order, with a small gap and no overlaps. Original array order is preserved.
 */
export function compactPositions(
  profile: Profile,
  sizeOf: SizeOf = estimatedNodeSize,
  gap = 8,
): StepNode[] {
  const nodes = profile.nodes;
  if (!nodes.length) return nodes;
  const pad = 8;
  const sized = nodes.map((node, index) => ({ node, size: nodeSize(node, sizeOf), index }));
  // Reading order (top-to-bottom, then left-to-right) keeps packing stable.
  const ordered = sized.slice().sort((a, b) =>
    (a.node.y - b.node.y) || (a.node.x - b.node.x) || (a.index - b.index));
  const maxW = Math.max(NODE_WIDTH, ...sized.map((item) => item.size.w));
  const colWidth = maxW + gap;
  const count = ordered.length;

  // Pick the column count that minimizes the resulting bounding box.
  let bestCols = 1;
  let bestArea = Infinity;
  for (let cols = 1; cols <= count; cols++) {
    const colHeights = new Array<number>(cols).fill(pad);
    for (const item of ordered) {
      let c = 0;
      for (let k = 1; k < cols; k++) if (colHeights[k]! < colHeights[c]!) c = k;
      colHeights[c]! += item.size.h + gap;
    }
    const width = pad * 2 + cols * colWidth - gap;
    const height = Math.max(...colHeights) + pad;
    const area = width * height;
    if (area < bestArea) {
      bestArea = area;
      bestCols = cols;
    }
  }

  // Pack into the chosen columns, always dropping into the shortest column.
  const colHeights = new Array<number>(bestCols).fill(pad);
  const posMap = new Map<string, { x: number; y: number }>();
  for (const item of ordered) {
    let c = 0;
    for (let k = 1; k < bestCols; k++) if (colHeights[k]! < colHeights[c]!) c = k;
    posMap.set(item.node.id, { x: pad + c * colWidth, y: colHeights[c]! });
    colHeights[c]! += item.size.h + gap;
  }

  const placed = nodes.map((node) => {
    const p = posMap.get(node.id);
    return p ? { ...node, x: Math.round(p.x), y: Math.round(p.y) } : node;
  });
  return separateNodes(placed, sizeOf, gap);
}

/**
 * "Main branch" mode. The main branch — the start card plus following each
 * card's first original branch (first targeted exit) — is laid out as a
 * straight horizontal line. Every other card is a branch card and lines up
 * with it in a straight line, ordered *via its original branch*: by which
 * source card's original branch leads to it, then by original branch (exit)
 * order. No cards overlap. Original array order is preserved.
 */
export function mainBranchPositions(
  profile: Profile,
  sizeOf: SizeOf = estimatedNodeSize,
  gap = 24,
): StepNode[] {
  const nodes = profile.nodes;
  if (!nodes.length) return nodes;
  const pad = 24;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const profileIndex = new Map(nodes.map((node, index) => [node.id, index]));

  // Main branch: root, then keep taking the first original branch with a target.
  const mainLine: string[] = [];
  const seen = new Set<string>();
  let current: string | null | undefined = profile.rootId;
  while (current && byId.has(current) && !seen.has(current)) {
    seen.add(current);
    mainLine.push(current);
    const node: StepNode = byId.get(current)!;
    const next: ExitDef | undefined = node.exits.find((exit) => exit.targetId && byId.has(exit.targetId) && !seen.has(exit.targetId));
    current = next?.targetId ?? null;
  }
  const mainSet = new Set(mainLine);
  const mainOrder = new Map(mainLine.map((id, index) => [id, index]));

  // Order branch cards via their original branch: source order, then exit order.
  const originalBranchKey = (id: string): [number, number] => {
    let best: [number, number] = [Infinity, Infinity];
    for (const source of nodes) {
      source.exits.forEach((exit, exitIndex) => {
        if (exit.targetId !== id) return;
        const order = mainOrder.has(source.id)
          ? (mainOrder.get(source.id) ?? 0)
          : mainLine.length + (profileIndex.get(source.id) ?? 0);
        if (order < best[0] || (order === best[0] && exitIndex < best[1])) best = [order, exitIndex];
      });
    }
    if (best[0] === Infinity) best = [mainLine.length + (profileIndex.get(id) ?? 0), 0];
    return best;
  };

  const sized = (node: StepNode) => nodeSize(node, sizeOf);
  const pos = new Map<string, { x: number; y: number }>();
  const colWidth = NODE_WIDTH + gap;

  // Main branch: straight horizontal line.
  let mainHeight = 140;
  mainLine.forEach((id, index) => {
    const node = byId.get(id)!;
    mainHeight = Math.max(mainHeight, sized(node).h);
    pos.set(id, { x: pad + index * colWidth, y: pad });
  });

  // Branch cards: straight horizontal line under the main branch, via original branch.
  const branches = nodes
    .filter((node) => !mainSet.has(node.id))
    .map((node) => ({ node, key: originalBranchKey(node.id), index: profileIndex.get(node.id) ?? 0 }))
    .sort((a, b) => (a.key[0] - b.key[0]) || (a.key[1] - b.key[1]) || (a.index - b.index));
  const branchY = pad + mainHeight + gap;
  branches.forEach((entry, index) => {
    pos.set(entry.node.id, { x: pad + index * colWidth, y: branchY });
  });

  const placed = nodes.map((node) => {
    const p = pos.get(node.id);
    return p ? { ...node, x: Math.round(p.x), y: Math.round(p.y) } : node;
  });
  return separateNodes(placed, sizeOf, gap);
}

export function fieldValues(fields: FieldDef[], raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = (raw[field.key] ?? "").trim();
    if (value) out[field.key] = value;
  }
  return out;
}

export function missingRequired(node: StepNode, raw: Record<string, string>): string[] {
  return node.fields
    .filter((field) => field.required && !(raw[field.key] ?? "").trim())
    .map((field) => field.label || field.key);
}

export function varsAt(
  profile: Profile,
  answers: RunAnswer[],
  extra: Record<string, string>,
  at: Date,
  startedAt?: Date,
): Record<string, string> {
  const vars: Record<string, string> = { ...builtinVars(profile, at, startedAt) };
  for (const answer of answers) Object.assign(vars, answer.fields);
  Object.assign(vars, extra);
  return vars;
}

function resolvedAutofill(node: StepNode, vars: Record<string, string>): AutofillEntry[] {
  if (!fillsForm(node)) return [];
  const entries: AutofillEntry[] = [];
  for (const field of node.fields) {
    if (!isFormField(field)) continue;
    const formField = formFieldName(field);
    if (!formField) continue;
    const value = vars[field.key] ?? "";
    if (!value) continue;
    entries.push({
      formField,
      value,
      label: field.label.trim() || formField,
      stepId: node.id,
      stepTitle: node.title,
    });
  }
  for (const mapping of node.mappings) {
    const formField = mapping.formField.trim();
    if (!formField || !mapping.template.trim()) continue;
    const rendered = renderTemplate(mapping.template, vars);
    if (!rendered.text) continue;
    entries.push({
      formField,
      value: rendered.text,
      label: mapping.label?.trim() || formField,
      stepId: node.id,
      stepTitle: node.title,
    });
  }
  return entries;
}

export function previewStepText(
  profile: Profile,
  node: StepNode,
  answers: RunAnswer[],
  raw: Record<string, string>,
  exitId: string | null,
  at = new Date(),
  startedAt?: Date,
): { noteText: string; clipboardText: string | null; missing: string[] } {
  const values = fieldValues(node.fields, raw);
  const vars = varsAt(profile, answers, values, at, startedAt);
  const missing: string[] = [];
  const parts: string[] = [];
  if (node.noteLine.trim()) {
    const rendered = renderTemplate(node.noteLine, vars);
    missing.push(...rendered.missing);
    if (rendered.text) parts.push(rendered.text);
  }
  const exit = node.exits.find((item) => item.id === exitId);
  if (exit?.noteLine?.trim()) {
    const rendered = renderTemplate(exit.noteLine, vars);
    missing.push(...rendered.missing);
    if (rendered.text) parts.push(rendered.text);
  }
  let clipboardText: string | null = null;
  if (node.handoff === "clipboard" || node.handoff === "both") {
    const template = node.clipboardTemplate.trim() || node.noteLine;
    const rendered = renderTemplate(template, vars);
    missing.push(...rendered.missing);
    clipboardText = rendered.text;
  }
  return { noteText: parts.join("\n"), clipboardText, missing: [...new Set(missing)] };
}

export function startRun(profile: Profile, deviceName = "Grove Field"): Run {
  const at = nowIso();
  return {
    format: "grove-run",
    formatVersion: FORMAT_VERSION,
    id: uid("run"),
    profileId: profile.id,
    profileName: profile.name,
    jobType: profile.jobType,
    accent: profile.accent,
    startedAt: at,
    updatedAt: at,
    finishedAt: null,
    deviceName,
    path: [],
    notes: null,
  };
}

export function currentStep(profile: Profile, run: Run): StepNode | null {
  if (run.finishedAt) return null;
  if (run.path.length === 0) return nodeById(profile, profile.rootId);
  const last = run.path[run.path.length - 1];
  if (!last?.exitId) return null;
  const node = nodeById(profile, last.stepId);
  const exit = node?.exits.find((item) => item.id === last.exitId);
  if (!exit?.targetId) return null;
  return nodeById(profile, exit.targetId);
}

export function sanitizePhotoName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return clean || "Grove photo";
}

export function photoBaseName(step: StepNode, vars: Record<string, string>): string {
  const template = step.photo?.filename?.trim();
  const raw = template ? renderTemplate(template, { ...vars, title: step.title }).text : step.title;
  return sanitizePhotoName(raw || step.title || "Grove photo");
}

export function recordStep(
  profile: Profile,
  run: Run,
  raw: Record<string, string>,
  exitId: string | null,
  at = new Date(),
  photoName?: string | null,
): { ok: true; run: Run; done: boolean } | { ok: false; error: string } {
  const node = currentStep(profile, run);
  if (!node) return { ok: false, error: "This run has already finished." };
  const missing = missingRequired(node, raw);
  if (missing.length) {
    return { ok: false, error: `Still needed: ${missing.join(", ")}` };
  }
  const finishing = node.kind === "finish";
  let chosenId = exitId;
  if (!finishing && !chosenId && node.exits.length === 1) {
    chosenId = node.exits[0]?.id ?? null;
  }
  const exit = finishing ? null : node.exits.find((item) => item.id === chosenId) ?? null;
  if (!finishing && node.exits.length > 0 && !exit) {
    return { ok: false, error: "Choose which branch to take." };
  }
  const values = fieldValues(node.fields, raw);
  const started = new Date(run.startedAt);
  const vars = varsAt(profile, run.path, values, at, started);
  const preview = previewStepText(profile, node, run.path, raw, exit?.id ?? null, at, started);
  if (photoName?.trim()) {
    const line = `Photo saved to the camera roll as ${photoName.trim()}.jpg`;
    preview.noteText = [preview.noteText, line].filter(Boolean).join("\n");
  }
  const stepStart = run.path.length
    ? new Date(run.path[run.path.length - 1]?.at ?? run.startedAt).getTime()
    : started.getTime();
  const answer: RunAnswer = {
    stepId: node.id,
    stepTitle: node.title,
    fields: values,
    fieldLabels: Object.fromEntries(node.fields.map((field) => [field.key, field.label])),
    exitId: exit?.id ?? null,
    exitLabel: exit?.label ?? null,
    at: nowIso(at),
    stepMs: Math.max(0, at.getTime() - stepStart),
    noteText: preview.noteText,
    clipboardText: preview.clipboardText,
    clipboardLabel: preview.clipboardText ? node.clipboardLabel || "Copy line" : null,
    autofill: resolvedAutofill(node, vars),
  };
  const path = [...run.path, answer];
  const done = finishing || !exit?.targetId;
  const next: Run = {
    ...run,
    profileName: profile.name,
    jobType: profile.jobType,
    accent: profile.accent,
    path,
    updatedAt: nowIso(at),
    finishedAt: done ? nowIso(at) : null,
    notes: null,
  };
  if (done) next.notes = compileNotes(profile, next);
  return { ok: true, run: next, done };
}

export function popStep(run: Run): Run {
  if (run.path.length === 0) return run;
  return {
    ...run,
    path: run.path.slice(0, -1),
    finishedAt: null,
    notes: null,
    updatedAt: nowIso(),
  };
}

/** Every answered field and branch choice, paired with the step that collected it. */
export function filledFields(run: Run): FilledEntry[] {
  const times = stepTimes(run);
  const filled: FilledEntry[] = [];
  run.path.forEach((answer, index) => {
    const ms = answer.stepMs ?? times[index]?.ms ?? 0;
    const time = formatDuration(ms);
    for (const [key, raw] of Object.entries(answer.fields)) {
      const value = raw.trim();
      if (!value) continue;
      filled.push({
        stepId: answer.stepId,
        stepTitle: answer.stepTitle,
        stepIndex: index,
        label: answer.fieldLabels?.[key]?.trim() || key,
        value,
        kind: "field",
        ms,
        time,
      });
    }
    const branch = answer.exitLabel?.trim();
    if (branch) {
      filled.push({
        stepId: answer.stepId,
        stepTitle: answer.stepTitle,
        stepIndex: index,
        label: answer.stepTitle || "Branch",
        value: branch,
        kind: "branch",
        ms,
        time,
      });
    }
  });
  return filled;
}

/** Older walks stored branch rows as “Branch”; show the step title instead. */
export function normalizeFilledEntries(filled: FilledEntry[]): FilledEntry[] {
  return filled.map((entry) => {
    if (entry.kind !== "branch" && entry.label !== "Branch") return entry;
    return { ...entry, kind: "branch", label: entry.stepTitle || entry.label };
  });
}

/** Fields, branch choices and timing collected under each answered step. */
export function summarySections(steps: CompiledNotes["steps"], filled: FilledEntry[]): SummarySection[] {
  const indexed = new Map<number, FilledEntry[]>();
  const loose = new Map<string, FilledEntry[]>();
  for (const entry of normalizeFilledEntries(filled)) {
    if (typeof entry.stepIndex === "number") {
      const list = indexed.get(entry.stepIndex) ?? [];
      list.push(entry);
      indexed.set(entry.stepIndex, list);
    } else {
      const key = `${entry.stepId}\u0000${entry.time}`;
      const list = loose.get(key) ?? [];
      list.push(entry);
      loose.set(key, list);
    }
  }
  return steps.map((step, index) => ({
    ...step,
    time: step.label,
    entries: [
      ...(indexed.get(index) ?? []),
      ...(loose.get(`${step.stepId}\u0000${step.label}`) ?? []),
    ].map((entry) => entry.kind === "branch"
      ? { ...entry, label: step.stepTitle || entry.stepTitle || entry.label }
      : entry),
  }));
}

export function compileNotes(profile: Pick<Profile, "name" | "jobType" | "formOrder" | "notesInForm">, run: Run): CompiledNotes {
  const finished = run.finishedAt ? new Date(run.finishedAt) : new Date();
  const blocks = run.path
    .filter((answer) => answer.noteText.trim())
    .map((answer) => ({
      stepId: answer.stepId,
      stepTitle: answer.stepTitle,
      text: answer.noteText.trim(),
    }));
  const taken = elapsedMs(run.startedAt, run.finishedAt ?? nowIso(finished));
  const elapsed = formatDuration(taken);
  const steps = stepTimes(run);
  const filled = filledFields(run);
  const text = blocks.map((block) => block.text).join("\n");
  const clipboardBlocks = run.path
    .filter((answer) => answer.clipboardText)
    .map((answer) => ({
      stepId: answer.stepId,
      stepTitle: answer.stepTitle,
      label: answer.clipboardLabel || "Copy line",
      text: answer.clipboardText ?? "",
    }));
  const autofillMap = new Map<string, AutofillEntry>();
  for (const answer of run.path) {
    for (const entry of answer.autofill) autofillMap.set(entry.formField, entry);
  }
  if (profile.notesInForm && text) {
    autofillMap.set(NOTES_FORM_FIELD, {
      formField: NOTES_FORM_FIELD,
      value: text,
      label: "Notes",
      stepId: "",
      stepTitle: "Finished notes",
    });
  }
  const autofill = orderAutofill([...autofillMap.values()], profile.formOrder);
  const formSheet = autofill.map((entry) => `${entry.label || entry.formField}: ${entry.value}`).join("\n");
  return {
    title: run.profileName || profile.name,
    profileName: run.profileName || profile.name,
    jobType: run.jobType || profile.jobType,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? nowIso(finished),
    elapsedMs: taken,
    elapsed,
    steps,
    filled,
    blocks,
    text,
    clipboardBlocks,
    autofill,
    formSheet,
  };
}

/**
 * Values to walk in Field, rebuilt from the saved notes so a tree option changed
 * after the walk still takes effect. The notes entry follows the current tree.
 */
export function walkFormEntries(
  profile: Pick<Profile, "nodes" | "formOrder" | "notesInForm">,
  run: Run,
  notes: CompiledNotes,
): AutofillEntry[] {
  const fillSteps = new Set(profile.nodes.filter(fillsForm).map((node) => node.id));
  const entries = (notes.autofill ?? [])
    .filter((entry) => entry.formField !== NOTES_FORM_FIELD && entry.value && fillSteps.has(entry.stepId));
  if (profile.notesInForm && notes.text) {
    entries.push({
      formField: NOTES_FORM_FIELD,
      value: notes.text,
      label: "Notes",
      stepId: "",
      stepTitle: "Finished notes",
    });
  }
  return orderAutofill(entries, profile.formOrder);
}

export interface FieldSearchResult {
  run: Run;
  entries: FilledEntry[];
}

/** Fields and branches in past walks whose label, value or step matches the query. */
export function searchRunFields(runs: Run[], query: string): FieldSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: FieldSearchResult[] = [];
  for (const run of runs) {
    const matches = normalizeFilledEntries(run.notes?.filled ?? filledFields(run)).filter((entry) => (
      `${entry.label}\n${entry.value}\n${entry.stepTitle}`.toLowerCase().includes(needle)
    ));
    if (matches.length) results.push({ run, entries: matches });
  }
  return results.sort((a, b) => (a.run.updatedAt < b.run.updatedAt ? 1 : -1));
}

export function stepTimes(run: Run): { stepId: string; stepTitle: string; ms: number; label: string }[] {
  return run.path.map((answer, index) => {
    const start = index === 0
      ? new Date(run.startedAt).getTime()
      : new Date(run.path[index - 1]?.at ?? run.startedAt).getTime();
    const ms = answer.stepMs ?? Math.max(0, new Date(answer.at).getTime() - start);
    return {
      stepId: answer.stepId,
      stepTitle: answer.stepTitle,
      ms,
      label: formatDuration(ms),
    };
  });
}

export function collectedFields(run: Run): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const answer of run.path) Object.assign(vars, answer.fields);
  return vars;
}
