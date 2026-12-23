import { useEffect, useState } from "preact/hooks";
import {
  builtinVars,
  collectedFields,
  currentStep,
  elapsedMs,
  formatDuration,
  formatWhen,
  filledFields,
  fillsForm,
  isFormField,
  normalizeFilledEntries,
  NOTES_FORM_FIELD,
  photoBaseName,
  previewStepText,
  renderTemplate,
  searchRunFields,
  stepTimes,
  summarySections,
  templateParts,
  walkFormEntries,
} from "@grove/core";
import type { CompiledNotes, FilledEntry, FieldDef, Profile, StepNode } from "@grove/core";
import { copyText, tap, useField } from "./hooks";
import { Mark } from "./mark";
import { field } from "./store";

function takeNamedPhoto(filename: string, stepId: string): Promise<{ ok: boolean; name: string; error?: string }> {
  const native = window.GroveCamera;
  if (native?.takePhoto) {
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        window.grovePhotoWaiter = undefined;
        resolve({ ok: false, name: filename, error: "The camera didn’t answer." });
      }, 120000);
      window.grovePhotoWaiter = (result) => {
        window.clearTimeout(timer);
        resolve({ ok: !!result.ok, name: result.name || filename, error: result.error });
      };
      native.takePhoto(filename, stepId);
    });
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.capture = "environment";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ ok: false, name: filename, error: "No photo was taken." });
        return;
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${filename}.jpg`;
      link.click();
      URL.revokeObjectURL(url);
      resolve({ ok: true, name: filename });
    };
    input.click();
  });
}

function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  return now;
}

export function TaskClock({
  startedAt,
  finishedAt,
  stepStartedAt,
}: {
  startedAt: string;
  finishedAt?: string | null;
  stepStartedAt?: string;
}) {
  const now = useNow(!finishedAt);
  const end = finishedAt ? new Date(finishedAt).getTime() : now;
  return (
    <div class="clocks">
      <div>
        <span class="label">Task</span>
        <strong>{formatDuration(Math.max(0, end - new Date(startedAt).getTime()))}</strong>
      </div>
      {stepStartedAt && (
        <div>
          <span class="label">This step</span>
          <strong>{formatDuration(Math.max(0, end - new Date(stepStartedAt).getTime()))}</strong>
        </div>
      )}
    </div>
  );
}

export function ImportConfig({ label = "Import configuration", primary = false }: { label?: string; primary?: boolean }) {
  return (
    <label class={primary ? "btn primary file" : "btn file"}>
      {label}
      <input
        type="file"
        accept=".grove,.json,application/json,text/plain,*/*"
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          try {
            field.importJson(JSON.parse(await file.text()));
            field.ping(field.data.lastMessage || "Configuration imported.");
          } catch (error) {
            field.ping(error instanceof Error ? error.message : "That isn’t a Grove configuration.");
          }
        }}
      />
    </label>
  );
}

function download(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function Home() {
  const store = useField();
  const active = store.data.runs.find((run) => run.id === store.data.activeRunId && !run.finishedAt)
    ?? store.data.runs.find((run) => !run.finishedAt);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;

  return (
    <>
      <header class="top">
        <div class="brand">
          <Mark />
          <div>
            <strong>Grove</strong>
            <span>Field</span>
          </div>
        </div>
        <p>Walk the tree. Leave with the notes.</p>
      </header>
      <main class="pad">
        {active && (
          <button class="resume" onClick={() => field.openRun(active.id)}>
            <span class="label">In progress</span>
            <strong>{active.profileName}</strong>
            <em>Continue where you left off</em>
          </button>
        )}
        <div class="stack">
          {store.data.profiles.map((profile) => {
          const open = store.data.runs.find((run) => run.profileId === profile.id && !run.finishedAt);
          return (
            <button key={profile.id} class="tree" onClick={() => { tap(); field.start(profile.id); }}>
              <i style={{ background: profile.accent }} />
              <span>
                <strong>{profile.name}</strong>
                <em>{open ? "Continue" : `${profile.jobType || "General"} · ${profile.nodes.length} steps`}</em>
              </span>
            </button>
          );
        })}
        </div>
        {!store.data.profiles.length && (
          <section class="empty">
            <h1>No trees on this phone yet.</h1>
            <p>In Grove Studio, export a configuration for the tree, then import that file here.</p>
            <ImportConfig label="Import configuration" primary />
            <button class="btn" onClick={() => field.show("sync")}>Sync over USB</button>
            <button class="btn" onClick={() => field.loadSample()}>Load sample tree</button>
          </section>
        )}
        {!!store.data.profiles.length && <ImportConfig label="Import configuration" />}
        {!standalone && !window.groveHost && <p class="fine">Add Grove Field to your home screen if you want it to open like an app. It still works from the browser.</p>}
      </main>
    </>
  );
}

function FieldControl({ field: item, value }: { field: FieldDef; value: string }) {
  if (item.type === "yesno" || item.type === "choice") {
    const options = item.type === "yesno" ? ["Yes", "No"] : item.options ?? [];
    return (
      <div class="choices">
        {options.map((option) => (
          <button key={option} class={value === option ? "choice on" : "choice"} onClick={() => { tap(); field.setDraft(item.key, option); }}>
            {option}
          </button>
        ))}
      </div>
    );
  }
  if (item.type === "longtext") {
    return (
      <textarea
        rows={4}
        value={value}
        placeholder={item.placeholder}
        onInput={(event) => field.setDraft(item.key, event.currentTarget.value)}
      />
    );
  }
  const type = item.type === "number" ? "number" : item.type === "date" ? "date" : item.type === "time" ? "time" : "text";
  return (
    <input
      type={type}
      value={value}
      placeholder={item.placeholder}
      inputMode={item.type === "number" ? "decimal" : "text"}
      onInput={(event) => field.setDraft(item.key, event.currentTarget.value)}
    />
  );
}

function liveVars(profileName: string, job: string, runFields: Record<string, string>, draft: Record<string, string>) {
  return {
    ...builtinVars({ name: profileName, jobType: job }, new Date()),
    ...runFields,
    ...Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])),
  };
}

function fieldLabels(profile: Profile): Map<string, string> {
  const labels = new Map<string, string>();
  for (const node of profile.nodes) {
    for (const item of node.fields) {
      if (!labels.has(item.key)) labels.set(item.key, item.label.trim() || item.key);
    }
  }
  return labels;
}

function fillRows(step: StepNode, vars: Record<string, string>) {
  if (!fillsForm(step)) return [];
  const rows: { formField: string; value: string; label: string }[] = [];
  for (const item of step.fields) {
    if (!isFormField(item) || !vars[item.key]) continue;
    rows.push({ formField: item.key, value: vars[item.key] ?? "", label: item.label });
  }
  for (const mapping of step.mappings) {
    if (!mapping.formField.trim() || !mapping.template.trim()) continue;
    const text = renderTemplate(mapping.template, vars).text;
    if (!text) continue;
    rows.push({ formField: mapping.formField.trim(), value: text, label: mapping.label || mapping.formField });
  }
  return rows;
}

function groveTicketMessage(notes: CompiledNotes, filled: FilledEntry[]): string {
  const lines = filled.map((entry) => `${entry.label}: ${entry.value} (${entry.stepTitle} · ${entry.time})`);
  return [
    `Grove walk · ${notes.elapsed}`,
    notes.text,
    lines.length ? "Filled fields & branches:" : "",
    ...lines,
  ].filter(Boolean).join("\n");
}

export function RunScreen() {
  const store = useField();
  const run = store.run();
  const profile = run ? store.data.profiles.find((item) => item.id === run.profileId) ?? null : null;
  const step = profile && run ? currentStep(profile, run) : null;
  const fromFieldKit = Boolean(window.groveHost?.context?.ticket);
  const [error, setError] = useState("");
  const [shooting, setShooting] = useState(false);
  if (!run || !profile || !step) {
    return (
      <main class="pad">
        <p>This walk can’t continue. The tree may have been removed on sync.</p>
        <button class="btn" onClick={() => field.leave()}>Back</button>
      </main>
    );
  }
  const vars = liveVars(profile.name, profile.jobType, collectedFields(run), store.data.draft);
  const instructionParts = templateParts(step.instructions, vars);
  const labels = fieldLabels(profile);
  const hasInstructionCopy = instructionParts.some((part) => Boolean(part.key && part.value && labels.has(part.key)));
  const preview = previewStepText(profile, step, run.path, store.data.draft, null);
  const fills = fillRows(step, vars);
  const single = step.exits.length === 1 ? step.exits[0] : null;
  const savedPhoto = store.photoName(step.id);
  const photoNote = store.photoNote(step.id, !!step.photo?.note);

  async function go(exitId: string | null) {
    const result = field.advance(exitId);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError("");
    tap();
    if (result.clipboard) {
      const ok = await copyText(result.clipboard);
      field.ping(ok ? "Line copied." : "Couldn’t copy. Use the copy button.");
    }
  }

  return (
    <div class="run">
      <header class="run-top" style={{ background: profile.accent }}>
        <button class="text" onClick={() => { field.back(); setError(""); }}>Back</button>
        <span>{profile.name}</span>
        <em>Step {run.path.length + 1}</em>
      </header>
      <TaskClock
        startedAt={run.startedAt}
        stepStartedAt={run.path.at(-1)?.at ?? run.startedAt}
      />
      <main class="pad">
        {!!run.path.length && <p class="crumb">{run.path.map((answer) => answer.stepTitle).slice(-3).join("  →  ")}</p>}
        <h1>{step.title}</h1>
        {step.instructions.trim() && (
          <p class="instructions">
            {instructionParts.map((part, index) => {
              const label = part.key ? labels.get(part.key) : undefined;
              const value = part.value;
              if (!label || !value) return part.text;
              return (
                <button
                  key={`${part.key}-${index}`}
                  type="button"
                  class="inline-copy"
                  title={`Copy ${label}`}
                  aria-label={`Copy ${label}: ${value}`}
                  onClick={async () => {
                    const ok = await copyText(value);
                    field.ping(ok ? `${label} copied.` : "Copy failed.");
                  }}
                >
                  {value}
                  <span class="copy-mark" aria-hidden="true">⧉</span>
                </button>
              );
            })}
          </p>
        )}
        {hasInstructionCopy && <p class="copy-hint">Tap a highlighted value to copy it.</p>}
        {step.photo?.enabled && (
          <section class="handoff">
            <span class="label">Camera roll</span>
            <p>{savedPhoto ? `Saved as ${savedPhoto}.jpg` : `The photo will be named “${photoBaseName(step, vars)}.jpg”.`}</p>
            <button
              class="btn"
              disabled={shooting}
              onClick={async () => {
                setShooting(true);
                const wanted = photoBaseName(step, vars);
                const result = await takeNamedPhoto(wanted, step.id);
                setShooting(false);
                if (!result.ok) {
                  field.ping(result.error || "The photo wasn’t saved.");
                  return;
                }
                field.ping(`Saved to the camera roll as ${result.name || wanted}.jpg`);
              }}
            >
              {shooting ? "Opening camera…" : savedPhoto ? "Take another photo" : "Take photo"}
            </button>
            <label class="check">
              <input
                type="checkbox"
                checked={photoNote}
                onChange={(event) => field.setPhotoNote(step.id, event.currentTarget.checked)}
              />
              Mention this photo in the notes
            </label>
          </section>
        )}
        {step.fields.map((item) => (
          <label class="ask" key={item.id}>
            <span>{item.label}{item.required ? " *" : ""}</span>
            {fromFieldKit && item.fieldKit && <small>From FieldKit ticket</small>}
            {item.help && <small>{item.help}</small>}
            <FieldControl field={item} value={store.data.draft[item.key] ?? ""} />
          </label>
        ))}
        {(step.handoff === "clipboard" || step.handoff === "both") && (
          <section class="handoff">
            <span class="label">Clipboard line</span>
            <p>{preview.clipboardText || "Fill the fields and this line will write itself."}</p>
            <button
              class="btn"
              disabled={!preview.clipboardText}
              onClick={async () => {
                if (!preview.clipboardText) return;
                const ok = await copyText(preview.clipboardText);
                field.ping(ok ? "Copied." : "Copy failed.");
              }}
            >
              {step.clipboardLabel || "Copy line"}
            </button>
          </section>
        )}
        {!!fills.length && (
          <section class="handoff">
            <span class="label">Form fields</span>
            {fills.map((row) => (
              <div class="fill" key={row.formField}>
                <span>{row.label}</span>
                <strong>{row.value}</strong>
                <button class="text" onClick={async () => { await copyText(row.value); field.ping("Copied."); }}>Copy</button>
              </div>
            ))}
          </section>
        )}
        {error && <p class="form-error">{error}</p>}
        <div class="stack tight">
          {step.kind === "finish" || step.exits.length === 0 ? (
            <button class="btn primary" onClick={() => go(null)}>Build the notes</button>
          ) : single ? (
            <button class="btn primary" onClick={() => go(single.id)}>{single.label === "Next" ? "Continue" : single.label}</button>
          ) : step.exits.map((exit) => (
            <button key={exit.id} class="btn primary" onClick={() => go(exit.id)}>{exit.label || "Continue"}</button>
          ))}
        </div>
      </main>
    </div>
  );
}

export function NotesScreen() {
  const store = useField();
  const run = store.run();
  const profile = run ? store.data.profiles.find((item) => item.id === run.profileId) ?? null : null;
  const notes = run?.notes;
  const walkIndex = store.walkIndex;
  const [sending, setSending] = useState(false);
  const walkItems = run && notes && profile ? walkFormEntries(profile, run, notes) : notes?.autofill ?? [];
  const walking = walkIndex != null ? walkItems[walkIndex] : null;
  useEffect(() => {
    const native = window.GroveWalk;
    if (!native) return;
    if (walking && walkIndex != null) {
      native.start(JSON.stringify({
        label: walking.label,
        value: walking.value,
        index: walkIndex + 1,
        total: walkItems.length,
      }));
    } else {
      native.stop();
    }
  }, [walking?.label, walking?.value, walkIndex, walkItems.length]);
  useEffect(() => () => window.GroveWalk?.stop(), []);
  if (!run || !notes) {
    return <main class="pad"><button class="btn" onClick={() => field.leave()}>Home</button></main>;
  }
  const filled = normalizeFilledEntries(notes.filled ?? filledFields(run));
  const finishedNotes = notes;
  const summary = filled;
  const hostTicket = window.groveHost?.context?.ticket;
  async function sendToTicket() {
    if (!hostTicket || !window.groveHost?.submitNotes) return;
    setSending(true);
    try {
      const result = await window.groveHost.submitNotes({
        ticketId: hostTicket.id,
        text: finishedNotes.text,
        message: groveTicketMessage(finishedNotes, summary),
        elapsed: finishedNotes.elapsed,
        profileName: finishedNotes.profileName,
        filled: summary.map((entry) => ({
          label: entry.label,
          value: entry.value,
          stepTitle: entry.stepTitle,
          time: entry.time,
        })),
      });
      if (result?.ok === false) {
        field.ping(result.error || "FieldKit didn’t accept the notes.");
      } else {
        field.ping(`Sent to ticket #${hostTicket.id}.`);
        window.groveHost?.close?.();
      }
    } catch {
      field.ping("Couldn’t reach FieldKit.");
    } finally {
      setSending(false);
    }
  }
  if (walking) {
    const index = walkIndex ?? 0;
    const advance = () => {
      field.walkIndex = index + 1 >= walkItems.length ? null : index + 1;
      field.emitPublic();
    };
    const copyAndNext = async () => {
      await copyText(walking.value);
      tap();
      field.ping("Copied. Paste it, then come back.");
      advance();
    };
    return (
      <div class="walk">
        <header class="run-top">
          <button class="text" onClick={() => { field.walkIndex = null; field.emitPublic(); }}>Close</button>
          <span>Form fill</span>
          <em>{index + 1} / {walkItems.length}</em>
        </header>
        <main class="pad walk-body">
          <span class="label">{walking.label}</span>
          <p class="form-name">{walking.stepTitle}</p>
          <p class={walking.formField === NOTES_FORM_FIELD ? "form-value notes" : "form-value"}>{walking.value}</p>
          <button class="btn primary" onClick={copyAndNext}>Copy and next</button>
          <button class="btn" onClick={advance}>Skip</button>
          <p class="fine">Switch to the form if you need to. The Grove bubble stays with you: tap it to copy this value and move on.</p>
        </main>
        <button class="walk-bubble" onClick={copyAndNext} aria-label="Copy value and next">
          <span>{index + 1}</span>
          <strong>Copy</strong>
        </button>
      </div>
    );
  }
  return (
    <div class="notes">
      <header class="run-top dark">
        <button class="text" onClick={() => field.leave()}>Done</button>
        <span>Notes</span>
        <em>{formatWhen(notes.finishedAt)}</em>
      </header>
      <main class="pad">
        <TaskClock startedAt={run.startedAt} finishedAt={run.finishedAt} />
        {hostTicket && (
          <p class="fine">Linked to FieldKit ticket #{hostTicket.id}{hostTicket.title ? ` · ${hostTicket.title}` : ""}</p>
        )}
        <pre class="ticket">{notes.text}</pre>
        {(!!(notes.steps ?? stepTimes(run)).length || !!filled.length) && (
          <>
            <span class="label">Step summary</span>
            <div class="summary-groups">
              {summarySections(notes.steps ?? stepTimes(run), filled).map((section, index) => (
                <section class="summary-group" key={`${section.stepId}-${index}`}>
                  <header>
                    <strong>{section.stepTitle}</strong>
                    <em>{section.time}</em>
                  </header>
                  {section.entries.length ? (
                    <ul>
                      {section.entries.map((entry, entryIndex) => (
                        <li class={entry.kind === "branch" ? "branch" : undefined} key={`${entry.label}-${entryIndex}`}>
                          {entry.kind !== "branch" && <span>{entry.label}</span>}
                          <strong>{entry.value}</strong>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p class="fine">No values on this step.</p>
                  )}
                </section>
              ))}
            </div>
          </>
        )}
        <div class="stack tight">
          {hostTicket && window.groveHost?.submitNotes && (
            <button class="btn primary" disabled={sending} onClick={sendToTicket}>
              {sending ? "Sending…" : `Send to ticket #${hostTicket.id}`}
            </button>
          )}
          <button class="btn primary" onClick={async () => { await copyText(notes.text); field.ping("Notes copied."); }}>Copy all notes</button>
          {notes.clipboardBlocks.map((block) => (
            <button key={block.stepId + block.label} class="btn" onClick={async () => { await copyText(block.text); field.ping("Copied."); }}>
              {block.label}
            </button>
          ))}
          {!!walkItems.length && (
            <button class="btn" onClick={() => { field.walkIndex = 0; field.emitPublic(); }}>Walk the form</button>
          )}
        </div>
        {notes.blocks.length > 1 && (
          <ul class="blocks">
            {notes.blocks.map((block) => (
              <li key={block.stepId + block.text}>
                <span>{block.stepTitle}</span>
                <p>{block.text}</p>
                <button class="text" onClick={async () => { await copyText(block.text); field.ping("Copied."); }}>Copy line</button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

export function History() {
  const store = useField();
  const [query, setQuery] = useState("");
  const runs = [...store.data.runs].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const results = searchRunFields(store.data.runs, query);
  const matches = results.reduce((total, result) => total + result.entries.length, 0);
  return (
    <>
      <header class="top slim">
        <h1>History</h1>
      </header>
      <main class="pad">
        <label class="ask">
          <span>Find a field in past walks</span>
          <input
            value={query}
            placeholder="Customer, ticket, parts…"
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        {query.trim() ? (
          <>
            <p class="fine">
              {matches ? `${matches} field${matches === 1 ? "" : "s"} in ${results.length} walk${results.length === 1 ? "" : "s"}.` : "No fields matched that search."}
            </p>
            {results.map((result) => (
              <section class="search-run" key={result.run.id}>
                <header>
                  <strong>{result.run.profileName}</strong>
                  <em>{result.run.finishedAt ? formatWhen(result.run.finishedAt) : "In progress"}</em>
                </header>
                <ul>
                  {result.entries.map((entry, index) => (
                    <li class="search-field" key={`${entry.stepId}-${entry.label}-${index}`}>
                      <span>
                        {entry.label}
                        <small>{entry.stepTitle} · {entry.time}</small>
                      </span>
                      <strong>{entry.value}</strong>
                      <button
                        class="text"
                        onClick={async () => { await copyText(entry.value); tap(); field.ping("Copied."); }}
                      >
                        Copy
                      </button>
                    </li>
                  ))}
                </ul>
                <button class="text" onClick={() => field.openRun(result.run.id)}>Open this walk</button>
              </section>
            ))}
          </>
        ) : (
          <div class="stack">
            {runs.map((run) => (
              <button key={run.id} class="tree" onClick={() => field.openRun(run.id)}>
                <i style={{ background: run.accent || "#1e6b45" }} />
                <span>
                  <strong>{run.profileName}</strong>
                  <em>{run.finishedAt ? `${formatDuration(elapsedMs(run.startedAt, run.finishedAt))} · ${formatWhen(run.finishedAt)}` : `In progress · ${formatDuration(elapsedMs(run.startedAt))}`}</em>
                </span>
              </button>
            ))}
          </div>
        )}
        {!runs.length && <p class="fine">Finished walks stay on this phone, and come back to Studio when you sync the cable.</p>}
      </main>
    </>
  );
}

export function SyncScreen() {
  const store = useField();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <header class="top slim">
        <h1>Cable</h1>
      </header>
      <main class="pad">
        <p>Plug into the computer running Grove Studio. The code is on the Cable panel. This phone talks to the computer through the USB cable, not Wi-Fi.</p>
        <label class="ask">
          <span>Cable code</span>
          <input
            class="code"
            value={store.data.cableCode}
            autoCapitalize="characters"
            autoCorrect="off"
            onInput={(event) => field.setCable(event.currentTarget.value)}
          />
        </label>
        <label class="ask">
          <span>Studio address</span>
          <input
            value={store.data.cableOrigin}
            onInput={(event) => field.setCable(store.data.cableCode, event.currentTarget.value)}
          />
        </label>
        <label class="ask">
          <span>This phone’s name</span>
          <input value={store.data.deviceName} onInput={(event) => field.setName(event.currentTarget.value)} />
        </label>
        <button class="btn primary" disabled={busy} onClick={async () => { setBusy(true); await field.sync(); setBusy(false); }}>
          {busy ? "Syncing…" : "Sync now"}
        </button>
        {store.data.lastMessage && <p class="flash">{store.data.lastMessage}</p>}
        {store.data.lastSync && <p class="fine">Last sync {formatWhen(store.data.lastSync)}</p>}
        <ImportConfig label="Import configuration" primary />
        <button class="btn" onClick={() => download("grove-field.json", field.exportPayload())}>Export notes file</button>
        <p class="fine">Studio’s Export config writes a .grove.json file. Copy it to this phone and import it here. You don’t need the cable for that.</p>
      </main>
    </>
  );
}
