# Grove Field

Grove Field walks a process tree on the job and leaves you with clean notes.

It is the field companion to **Grove Studio**: Studio builds the tree, Field walks it step by step.

## What it does

- **Guided tree walks** — follow the next step instead of reconstructing the job from memory.
- **Captures the right details** — fields collect ticket/customer/site/diagnosis info as you go.
- **Builds the notes** — finished walks generate notes you can copy or send back.
- **Walk the form** — copy one value at a time into another system in the right order.
- **Branching workflows** — paths change based on choices (on site vs. remote, fault found vs. no fault, etc.).
- **Photo prompts** — steps can ask for a camera-roll photo named for the step/job.
- **Offline-friendly** — works locally on the device; sync when connected.
- **Cable/USB sync** — import configuration and sync with Grove Studio using a cable code.
- **History on device** — finished walks stay on the phone and can be synced back.

## Screenshots

| Mobile (home) | Mobile (walk) |
|---|---|
| ![Grove Field mobile](screenshots/grove-field-mobile.png) | ![Grove Field walk](screenshots/grove-field-walk.png) |

![Grove Field desktop view](screenshots/grove-field-home.png)

## Run locally

```bash
npm install
npm run dev
```

Then open the local Vite URL (defaults to http://127.0.0.1:5174 in this setup).

## Build

```bash
npm run build
```

## Project layout

- `apps/field/` — Grove Field Preact/Vite app
- `packages/core/` — shared Grove core logic
- `apps/android/` — Android shell/build scripts (if included)

## License

See repository history / project files for license details.
