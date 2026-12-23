import { BUILTIN_KEYS, templateKeys } from "./template.ts";
import { isFormField, nodeById, reachableIds } from "./tree.ts";
import type { Issue, Profile } from "./types.ts";

export function validateProfile(profile: Profile): Issue[] {
  const issues: Issue[] = [];
  if (!profile.name.trim()) issues.push({ level: "error", message: "The tree needs a name." });
  if (!profile.nodes.length) {
    issues.push({ level: "error", message: "This tree has no steps." });
    return issues;
  }
  const root = nodeById(profile, profile.rootId);
  if (!root) issues.push({ level: "error", message: "Pick a start step." });

  const keys = new Map<string, string>();
  for (const node of profile.nodes) {
    if (!node.title.trim()) {
      issues.push({ level: "warning", nodeId: node.id, message: "A step has no title." });
    }
    for (const field of node.fields) {
      if (!field.key.trim()) {
        issues.push({ level: "error", nodeId: node.id, message: `${node.title}: a field is missing its key.` });
        continue;
      }
      const prior = keys.get(field.key);
      if (prior) {
        issues.push({
          level: "error",
          nodeId: node.id,
          message: `“${field.key}” is used on both “${prior}” and “${node.title}”. Keys have to be unique so notes can tell them apart.`,
        });
      } else {
        keys.set(field.key, node.title);
      }
    }
    if (node.kind === "step" && node.exits.length === 0) {
      issues.push({
        level: "warning",
        nodeId: node.id,
        message: `“${node.title}” has no branch, so the notes will finish here.`,
      });
    }
    for (const exit of node.exits) {
      if (!exit.targetId) {
        issues.push({
          level: "warning",
          nodeId: node.id,
          message: `“${node.title}” → “${exit.label || "branch"}” isn’t connected.`,
        });
      } else if (!nodeById(profile, exit.targetId)) {
        issues.push({
          level: "error",
          nodeId: node.id,
          message: `“${node.title}” points at a missing step.`,
        });
      }
    }
    if ((node.handoff === "clipboard" || node.handoff === "both") && !node.clipboardTemplate.trim() && !node.noteLine.trim()) {
      issues.push({
        level: "warning",
        nodeId: node.id,
        message: `“${node.title}” is set to copy a line, but the line is empty.`,
      });
    }
    if (node.handoff === "autofill" || node.handoff === "both") {
      const named = node.fields.some(isFormField) || node.mappings.some((m) => m.formField.trim());
      if (!named) {
        issues.push({
          level: "warning",
          nodeId: node.id,
          message: `“${node.title}” is set to fill a form, but no form fields are named.`,
        });
      }
    }
    const known = new Set([...keys.keys(), ...BUILTIN_KEYS]);
    for (const token of templateKeys(`${node.noteLine}\n${node.clipboardTemplate}\n${node.exits.map((e) => e.noteLine ?? "").join("\n")}`)) {
      if (!known.has(token) && !BUILTIN_KEYS.includes(token)) {
        issues.push({
          level: "warning",
          nodeId: node.id,
          message: `“${node.title}” uses {{${token}}}, which isn’t a field yet.`,
        });
      }
    }
  }

  const reach = reachableIds(profile);
  for (const node of profile.nodes) {
    if (root && !reach.has(node.id)) {
      issues.push({
        level: "warning",
        nodeId: node.id,
        message: `“${node.title}” can’t be reached from the start.`,
      });
    }
  }
  return issues;
}
