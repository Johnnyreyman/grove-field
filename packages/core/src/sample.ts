import { makeExit, makeField, makeNode } from "./tree.ts";
import type { Profile } from "./types.ts";

export function sampleServiceProfile(): Profile {
  const open = makeNode("step", 64, 180, "Open the job");
  const where = makeNode("step", 400, 180, "How is this one handled?");
  const onsite = makeNode("step", 736, 40, "On site");
  const remote = makeNode("step", 736, 340, "Remote support");
  const found = makeNode("step", 1072, 180, "What did you find?");
  const repair = makeNode("step", 1408, 40, "Repair");
  const clear = makeNode("step", 1408, 340, "No fault");
  const closeout = makeNode("step", 1744, 180, "Closeout line");
  const finish = makeNode("finish", 2080, 180, "Notes ready");

  open.id = "step_open";
  where.id = "step_where";
  onsite.id = "step_onsite";
  remote.id = "step_remote";
  found.id = "step_found";
  repair.id = "step_repair";
  clear.id = "step_clear";
  closeout.id = "step_closeout";
  finish.id = "step_finish";

  open.instructions = "Start from the ticket. These three details show up in almost every line you’ll paste later.";
  open.fields = [
    makeField("Ticket", [], { key: "ticket", placeholder: "44128", required: true, formField: true }),
    makeField("Customer", ["ticket"], { key: "customer", placeholder: "Ada Ruiz", required: true, formField: true }),
    makeField("Site", ["ticket", "customer"], { key: "site", placeholder: "North warehouse", required: true, formField: true }),
  ];
  open.noteLine = "Ticket {{ticket}} for {{customer}} at {{site}}.";
  open.handoff = "autofill";
  open.exits = [makeExit("Next", where.id)];

  where.instructions = "Pick the path that matches the work. The branch you take is written into the notes.";
  where.exits = [
    { ...makeExit("On site", onsite.id), noteLine: "Handled on site." },
    { ...makeExit("Remote", remote.id), noteLine: "Handled remotely." },
  ];

  onsite.instructions = "Note the arrival before you open a panel or start a diagnosis.";
  onsite.fields = [
    makeField("Arrival", [], { key: "arrival", type: "time", required: true, placeholder: "14:10" }),
  ];
  onsite.noteLine = "Arrived at {{arrival}}.";
  onsite.exits = [makeExit("Start diagnosis", found.id)];

  remote.instructions = "Record how you reached them. That belongs in the closeout even when you never roll a truck.";
  remote.fields = [
    makeField("Channel", [], {
      key: "channel",
      type: "choice",
      required: true,
      options: ["Phone", "Remote desktop", "Email"],
      formField: true,
    }),
  ];
  remote.noteLine = "Remote support via {{channel}}.";
  remote.handoff = "autofill";
  remote.exits = [makeExit("Start diagnosis", found.id)];

  found.instructions = "Write the finding the way you want it to read on the form. Then branch on whether there was a fault.";
  found.fields = [
    makeField("Finding", [], {
      key: "finding",
      type: "longtext",
      required: true,
      placeholder: "Intermittent uplink. Link light drops under load.",
      formField: true,
    }),
  ];
  found.noteLine = "Finding: {{finding}}";
  found.handoff = "autofill";
  found.exits = [
    { ...makeExit("Fault found", repair.id), noteLine: "" },
    { ...makeExit("No fault", clear.id), noteLine: "No fault found." },
  ];

  repair.instructions = "What you did, and what you used. Leave parts blank if it was labor only — the line still reads cleanly.";
  repair.fields = [
    makeField("Action taken", [], {
      key: "action",
      type: "longtext",
      required: true,
      placeholder: "Reseated the fiber and replaced the SFP.",
      formField: true,
    }),
    makeField("Parts", ["action"], {
      key: "parts",
      placeholder: "SFP-10G",
      formField: true,
    }),
  ];
  repair.noteLine = "Action: {{action}}. Parts: {{parts}}.";
  repair.handoff = "autofill";
  repair.exits = [makeExit("Write the closeout", closeout.id)];

  clear.instructions = "Say what you ruled out, so the next person doesn’t repeat it.";
  clear.fields = [
    makeField("What you checked", [], {
      key: "checked",
      type: "longtext",
      required: true,
      placeholder: "Power, patch lead, and switch port. All stable for 20 minutes.",
      formField: true,
    }),
  ];
  clear.noteLine = "Checked: {{checked}}.";
  clear.handoff = "autofill";
  clear.exits = [makeExit("Write the closeout", closeout.id)];

  closeout.instructions =
    "This is the line you paste into the ticket. It also fills the summary field if the form has one named closeout_summary.";
  closeout.noteLine = "Ticket {{ticket}} closed for {{customer}} at {{site}}. {{finding}}";
  closeout.handoff = "both";
  closeout.clipboardLabel = "Copy closeout";
  closeout.clipboardTemplate =
    "Ticket {{ticket}} · {{customer}} · {{site}} · {{finding}}";
  closeout.mappings = [
    {
      id: "map_summary",
      formField: "closeout_summary",
      label: "Closeout summary",
      template: "Ticket {{ticket}} for {{customer}} at {{site}}. {{finding}} {{action}} {{checked}}",
    },
  ];
  closeout.exits = [makeExit("Finish", finish.id)];

  finish.instructions = "Copy the notes, or walk the form fields one at a time if you’re filling a page by hand.";
  finish.noteLine = "Closed {{date}} at {{time}}.";
  finish.handoff = "none";
  finish.exits = [];

  return {
    format: "grove-profile",
    formatVersion: 1,
    id: "prof_service_closeout",
    name: "Service closeout",
    jobType: "Field service",
    summary: "A branched closeout: on site or remote, fault or no fault, then a line you can paste into the ticket.",
    accent: "#1e6b45",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision: 1,
    rootId: open.id,
    sample: true,
    nodes: [open, where, onsite, remote, found, repair, clear, closeout, finish],
    handoffMigrated: true,
  };
}
