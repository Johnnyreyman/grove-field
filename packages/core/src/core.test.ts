import assert from "node:assert/strict";
import { groveConfig, parseGroveFile } from "./io.ts";
import { sampleServiceProfile } from "./sample.ts";
import { applyFieldSync, applyStudioSync } from "./sync.ts";
import { renderTemplate, templateParts } from "./template.ts";
import { NOTES_FORM_FIELD } from "./types.ts";
import {
  compactPositions,
  compileNotes,
  currentStep,
  emptyLibrary,
  fieldKitValue,
  filledFields,
  isFormField,
  makeField,
  migrateProfile,
  orderedWalkingFormOptions,
  parseChoiceOptions,
  photoBaseName,
  recordStep,
  sanitizePhotoName,
  searchRunFields,
  searchSteps,
  startRun,
  stepTimes,
  summarySections,
  tidyPositions,
  upsertProfile,
  walkFormEntries,
} from "./tree.ts";
import { estimatedNodeSize, findFreePosition, isFreeSpot, nodeRect, rectsOverlap, separateNodes } from "./layout.ts";
import { validateProfile } from "./validate.ts";

const profile = sampleServiceProfile();
const issues = validateProfile(profile);
const errors = issues.filter((issue) => issue.level === "error");
assert.equal(errors.length, 0, errors.map((issue) => issue.message).join("\n"));

assert.deepEqual(searchSteps(profile, "   "), []);
const titleHits = searchSteps(profile, "closeout");
assert.equal(titleHits[0]?.nodeId, "step_closeout");
assert.ok(titleHits[0]?.detail.includes("Step title"));
const branchHits = searchSteps(profile, "fault found");
assert.equal(branchHits[0]?.nodeId, "step_found");
assert.ok(branchHits[0]?.detail.includes("Branch · Fault found"));
const fieldHits = searchSteps(profile, "remote desktop");
assert.ok(fieldHits.some((hit) => hit.nodeId === "step_remote" && hit.detail.includes("Field · Channel")));
const mappingHits = searchSteps(profile, "closeout_summary");
assert.ok(mappingHits.some((hit) => hit.nodeId === "step_closeout" && hit.detail.includes("Form field · Closeout summary")));
assert.equal(searchSteps(profile, "repair")[0]?.nodeId, "step_repair");
assert.equal(searchSteps(profile, "no-such-step-text").length, 0);

assert.deepEqual(makeField("How reached out", [], { type: "choice" }).options, []);
assert.equal(makeField("How reached out", []).formField, false);
assert.equal(makeField("Ticket number", [], { type: "fieldkit", fieldKit: "ticket" }).fieldKit, "ticket");
const ticketRef = {
  id: 44128,
  title: "Printer jam",
  customer_name: "Ada Ruiz",
  customer_email: "ada@example.com",
  customer_phone: "555-0100",
  description: "Paper stuck in tray 2",
};
assert.equal(fieldKitValue(ticketRef, "ticket"), "44128");
assert.equal(fieldKitValue(ticketRef, "customer"), "Ada Ruiz");
assert.equal(fieldKitValue(ticketRef, "email"), "ada@example.com");
assert.equal(fieldKitValue(ticketRef, "phone"), "555-0100");
assert.equal(fieldKitValue(ticketRef, "title"), "Printer jam");
assert.equal(fieldKitValue(ticketRef, "description"), "Paper stuck in tray 2");
assert.equal(isFormField({ formField: true }), true);
assert.equal(isFormField({ formField: "legacy_form_id" }), true);
assert.equal(isFormField({ formField: false }), false);
assert.deepEqual(
  parseChoiceOptions("Phone\n\n  Remote desktop  \r\nEmail\nPhone"),
  ["Phone", "Remote desktop", "Email"],
);

const rendered = renderTemplate("Ticket {{ticket}} for {{customer}}", {
  ticket: "44128",
  customer: "Ada Ruiz",
});
assert.equal(rendered.text, "Ticket 44128 for Ada Ruiz");
assert.equal(rendered.missing.length, 0);

const missing = renderTemplate("Parts: {{parts}}", {});
assert.equal(missing.text, "Parts:");
assert.deepEqual(missing.missing, ["parts"]);

assert.deepEqual(templateParts("Ticket {{ticket}} for {{customer}}", { ticket: "44128", customer: "" }), [
  { text: "Ticket " },
  { text: "44128", key: "ticket", value: "44128" },
  { text: " for " },
  { text: "", key: "customer", value: "", missing: true },
]);
assert.deepEqual(templateParts("", { ticket: "44128" }), []);

assert.equal(photoBaseName(profile.nodes[0]!, {}), "Open the job");
assert.equal(
  photoBaseName({ ...profile.nodes[0]!, photo: { enabled: true, required: true, filename: "Job {{ticket}}" } }, { ticket: "44128" }),
  "Job 44128",
);
assert.equal(sanitizePhotoName('Front: panel/photo?'), "Front panel photo");

let run = startRun(profile, "Test phone");
assert.equal(currentStep(profile, run)?.id, "step_open");

const open = recordStep(profile, run, {
  ticket: "44128",
  customer: "Ada Ruiz",
  site: "North warehouse",
}, null, new Date("2026-11-22T18:10:00Z"), "Open job photo");
assert.equal(open.ok, true);
if (!open.ok) throw new Error("open failed");
assert.ok(open.run.path[0]?.noteText.includes("Photo saved to the camera roll as Open job photo.jpg"));
run = open.run;
assert.equal(currentStep(profile, run)?.title, "How is this one handled?");

const whereExit = profile.nodes.find((n) => n.id === "step_where")?.exits[0]?.id ?? null;
const where = recordStep(profile, run, {}, whereExit);
assert.equal(where.ok, true);
if (!where.ok) throw new Error(where.error);
run = where.run;
assert.equal(currentStep(profile, run)?.id, "step_onsite");

const onsite = recordStep(profile, run, { arrival: "2:10 PM" }, null);
assert.equal(onsite.ok, true);
if (!onsite.ok) throw new Error(onsite.error);
run = onsite.run;

const found = recordStep(profile, run, { finding: "Intermittent uplink." }, profile.nodes.find((n) => n.id === "step_found")?.exits[0]?.id ?? null);
assert.equal(found.ok, true);
if (!found.ok) throw new Error(found.error);
run = found.run;
assert.equal(currentStep(profile, run)?.id, "step_repair");

const repair = recordStep(profile, run, { action: "Replaced the SFP.", parts: "SFP-10G" }, null);
assert.equal(repair.ok, true);
if (!repair.ok) throw new Error(repair.error);
run = repair.run;

const close = recordStep(profile, run, {}, null);
assert.equal(close.ok, true);
if (!close.ok) throw new Error(close.error);
run = close.run;
assert.equal(currentStep(profile, run)?.kind, "finish");

const done = recordStep(profile, run, {}, null);
assert.equal(done.ok, true);
if (!done.ok) throw new Error(done.error);
run = done.run;
assert.ok(run.finishedAt);
assert.ok(run.notes?.text.includes("Ticket 44128"));
assert.ok(!run.notes?.text.includes("Took "));
assert.ok(!run.notes?.text.includes("Service closeout"));
assert.ok((run.notes?.steps.length ?? 0) > 0);
assert.ok(run.notes?.text.includes("Replaced the SFP."));
assert.ok(run.notes?.text.includes("SFP-10G"));
assert.ok(run.notes?.clipboardBlocks.some((block) => block.text.includes("44128")));
assert.ok(run.notes?.autofill.some((entry) => entry.formField === "ticket" && entry.value === "44128"));
assert.ok(run.notes?.autofill.some((entry) => entry.label === "Customer" && entry.value === "Ada Ruiz"));
assert.ok(run.notes?.autofill.some((entry) => entry.formField === "closeout_summary"));
assert.ok(run.notes?.formSheet.includes("Customer: Ada Ruiz"));
const reorderedProfile = { ...profile, formOrder: ["closeout_summary", "customer"] };
const reordered = compileNotes(reorderedProfile, run);
assert.deepEqual(reordered.autofill.slice(0, 2).map((entry) => entry.formField), ["closeout_summary", "customer"]);
assert.ok(reordered.formSheet.startsWith("Closeout summary:"));
assert.deepEqual(orderedWalkingFormOptions(reorderedProfile).slice(0, 2).map((option) => option.formField), [
  "closeout_summary",
  "customer",
]);
const withNotes = { ...reorderedProfile, notesInForm: true };
const notesInForm = compileNotes(withNotes, run);
assert.equal(orderedWalkingFormOptions(withNotes).at(-1)?.formField, NOTES_FORM_FIELD);
assert.equal(orderedWalkingFormOptions(withNotes).at(-1)?.kind, "notes");
assert.equal(notesInForm.autofill.at(-1)?.formField, NOTES_FORM_FIELD);
assert.equal(notesInForm.autofill.at(-1)?.value, notesInForm.text);
assert.equal(walkFormEntries(withNotes, run, notesInForm).at(-1)?.value, notesInForm.text);
assert.equal(walkFormEntries(reorderedProfile, run, notesInForm).some((entry) => entry.formField === NOTES_FORM_FIELD), false);
assert.ok(notesInForm.formSheet.includes("Notes:"));
const movedNotes = compileNotes({ ...withNotes, formOrder: [NOTES_FORM_FIELD, "customer"] }, run);
assert.equal(movedNotes.autofill[0]?.formField, NOTES_FORM_FIELD);
const copyOnlyProfile = {
  ...profile,
  nodes: profile.nodes.map((node) => node.id === "step_open" ? { ...node, handoff: "clipboard" as const } : node),
};
const copyOnly = recordStep(copyOnlyProfile, startRun(copyOnlyProfile), {
  ticket: "900",
  customer: "Copy only",
  site: "No form fill",
}, null);
assert.equal(copyOnly.ok, true);
if (!copyOnly.ok) throw new Error(copyOnly.error);
assert.ok(copyOnly.run.path[0]?.clipboardText);
assert.deepEqual(copyOnly.run.path[0]?.autofill, []);
assert.equal(orderedWalkingFormOptions(copyOnlyProfile).some((option) => option.formField === "ticket"), false);
assert.equal(walkFormEntries(copyOnlyProfile, run, notesInForm).some((entry) => entry.formField === "ticket"), false);

const legacyProfile = {
  ...profile,
  handoffMigrated: undefined,
  nodes: profile.nodes.map((node) => node.id === "step_open" ? { ...node, handoff: "none" as const } : node),
};
assert.equal(orderedWalkingFormOptions(legacyProfile).some((option) => option.formField === "ticket"), false);
const migratedLegacy = migrateProfile(legacyProfile);
assert.equal(migratedLegacy.handoffMigrated, true);
assert.equal(migratedLegacy.nodes.find((node) => node.id === "step_open")?.handoff, "autofill");
assert.ok(orderedWalkingFormOptions(migratedLegacy).some((option) => option.formField === "ticket"));
const migratedCopy = migrateProfile({
  ...profile,
  handoffMigrated: undefined,
  nodes: profile.nodes.map((node) => node.id === "step_open" ? { ...node, handoff: "clipboard" as const } : node),
});
assert.equal(migratedCopy.nodes.find((node) => node.id === "step_open")?.handoff, "both");
const reroutedAfterMigration = {
  ...migratedLegacy,
  nodes: migratedLegacy.nodes.map((node) => node.id === "step_open" ? { ...node, handoff: "clipboard" as const } : node),
};
assert.equal(migrateProfile(reroutedAfterMigration).nodes.find((node) => node.id === "step_open")?.handoff, "clipboard");
assert.equal(parseGroveFile({ profiles: [legacyProfile], runs: [], tombstones: [] }).profiles[0]?.handoffMigrated, true);
const legacySync = applyFieldSync(emptyLibrary("Phone"), {
  code: "ABCDEF",
  device: { id: "legacy", name: "Legacy", role: "field" },
  profiles: [legacyProfile],
  runs: [],
});
assert.equal(legacySync.response.adoptedProfiles, 1);
assert.equal(legacySync.library.profiles[0]?.handoffMigrated, true);

const filled = filledFields(run);
assert.ok(filled.some((entry) => entry.label === "Ticket" && entry.value === "44128"));
assert.ok(filled.some((entry) => entry.label === "Parts" && entry.value === "SFP-10G"));
const branchEntry = filled.find((entry) => entry.kind === "branch" && entry.value === "On site");
assert.equal(branchEntry?.label, "How is this one handled?");
assert.ok(filled.every((entry) => entry.label !== "Branch"));
assert.ok(filled.every((entry) => !!entry.time));
assert.deepEqual(run.notes?.filled ?? [], filled);
const search = searchRunFields([run], "SFP-10G");
assert.equal(search.length, 1);
assert.equal(search[0]?.entries.length, 1);
assert.equal(search[0]?.entries[0]?.label, "Parts");
assert.ok(searchRunFields([run], "on site")[0]?.entries.some((entry) => entry.kind === "branch"));
assert.equal(searchRunFields([run], "  ").length, 0);
assert.equal(searchRunFields([run], "nothing matches this").length, 0);
const sections = summarySections(stepTimes(run), filled);
assert.equal(sections.length, run.path.length);
assert.ok(sections.every((section) => section.entries.every((entry) => entry.stepIndex != null)));
const whereSection = sections.find((section) => section.stepId === "step_where");
assert.ok(whereSection?.entries.some((entry) => entry.kind === "branch" && entry.value === "On site"));
assert.ok(whereSection?.time);
const legacy = filled.map((entry) => entry.kind === "branch"
  ? { ...entry, label: "Branch", kind: undefined }
  : entry) as typeof filled;
const legacySections = summarySections(stepTimes(run), legacy);
assert.ok(legacySections.some((section) => section.entries.some((entry) => (
  entry.kind === "branch" && entry.label === section.stepTitle && entry.label !== "Branch"
))));

const rejected = recordStep(profile, startRun(profile), { ticket: "" }, null);
assert.equal(rejected.ok, false);

const library = upsertProfile(emptyLibrary("Desk"), profile);
const fieldRun = run;
const synced = applyFieldSync(library, {
  code: "ABCDEF",
  device: { id: "phone", name: "Phone", role: "field" },
  profiles: [],
  runs: [fieldRun],
});
assert.equal(synced.response.acceptedRuns, 1);
assert.equal(synced.library.runs.length, 1);

const phone = applyStudioSync(
  { profiles: [], runs: [], tombstones: [] },
  synced.response,
);
assert.equal(phone.profiles.length, 1);
assert.equal(phone.runs.length, 1);

const parsed = parseGroveFile(profile);
assert.equal(parsed.profiles[0]?.name, "Service closeout");
const config = parseGroveFile(groveConfig(profile));
assert.equal(config.profiles[0]?.id, profile.id);

const tidied = tidyPositions(profile);
assert.equal(tidied.length, profile.nodes.length);
assert.ok(tidied.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));

// ---- No-overlap canvas layout ----
const fixedSize = () => ({ w: 248, h: 150 });
function noOverlaps(nodes: { x: number; y: number }[]): boolean {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      if (a.x < b.x + 248 && a.x + 248 > b.x && a.y < b.y + 150 && a.y + 150 > b.y) return false;
    }
  }
  return true;
}
function noNodeOverlaps(nodes: import("./types.ts").StepNode[], sizeOf: typeof estimatedNodeSize): boolean {
  const rects = nodes.map((node) => nodeRect(node, sizeOf));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (rectsOverlap(rects[i]!, rects[j]!)) return false;
    }
  }
  return true;
}

// rectsOverlap: area overlap only; touching edges is fine
assert.equal(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false);
assert.equal(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 10, h: 10 }), true);
assert.equal(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 10, w: 10, h: 10 }), false);

// separateNodes pushes overlapping later cards apart; clean input returns identical reference
const overlapping = [
  { ...profile.nodes[0]!, id: "a", x: 100, y: 100 },
  { ...profile.nodes[1]!, id: "b", x: 120, y: 110 },
  { ...profile.nodes[2]!, id: "c", x: 130, y: 120 },
];
const separated = separateNodes(overlapping, fixedSize);
assert.ok(noOverlaps(separated));
assert.equal(separated[0]!.x, 100);
assert.equal(separated[0]!.y, 100);
const cleanSample = sampleServiceProfile().nodes;
assert.equal(separateNodes(cleanSample, estimatedNodeSize), cleanSample);

// findFreePosition never returns a spot that overlaps occupied cards
const occupied = [{ ...profile.nodes[0]!, id: "a", x: 0, y: 0 }];
const spot = findFreePosition(occupied, { x: 0, y: 0 }, { w: 248, h: 150 }, fixedSize);
assert.ok(isFreeSpot(occupied, spot.x, spot.y, { w: 248, h: 150 }, fixedSize));

// migrateProfile pulls overlapping saved cards apart
const stacked = {
  ...sampleServiceProfile(),
  nodes: sampleServiceProfile().nodes.map((node) => ({ ...node, x: 50, y: 50 })),
};
const unstacked = migrateProfile(stacked);
assert.ok(noOverlaps(unstacked.nodes));
assert.ok(noNodeOverlaps(unstacked.nodes, estimatedNodeSize));

// compactPositions packs tightly without overlap and shrinks total footprint
const spread = {
  ...sampleServiceProfile(),
  nodes: sampleServiceProfile().nodes.map((node, index) => ({ ...node, x: index * 1200, y: index * 1200 })),
};
const compacted = compactPositions(spread, estimatedNodeSize);
assert.equal(compacted.length, spread.nodes.length);
const footprint = (nodes: typeof spread.nodes) => {
  const maxX = Math.max(...nodes.map((n) => n.x + 248));
  const maxY = Math.max(...nodes.map((n) => n.y + 150));
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  return (maxX - minX) * (maxY - minY);
};
assert.ok(footprint(compacted) < footprint(spread.nodes));
assert.ok(noNodeOverlaps(compacted, estimatedNodeSize));

console.log("grove core ok");
