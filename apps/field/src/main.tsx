import { render } from "preact";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/source-sans-3/400.css";
import "@fontsource/source-sans-3/600.css";
import "@fontsource/source-sans-3/700.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/600.css";
import { App } from "./app";
import { copyText, tap } from "./hooks";
import { field } from "./store";
import "./styles.css";

export interface PhotoResult {
  ok: boolean;
  name: string;
  stepId?: string;
  error?: string;
}

declare global {
  interface Window {
    groveImport?: (text: string) => void;
    grovePhotoResult?: (raw: string) => void;
    grovePhotoWaiter?: (result: PhotoResult) => void;
    groveWalkAction?: (raw: string) => void;
    GroveCamera?: {
      takePhoto: (filename: string, stepId: string) => void;
      resultReceived?: () => void;
    };
    GroveWalk?: {
      start: (state: string) => void;
      stop: () => void;
      release: () => void;
    };
  }
}

window.grovePhotoResult = (raw: string) => {
  let result: PhotoResult;
  try {
    result = JSON.parse(raw) as PhotoResult;
  } catch {
    return;
  }
  if (result.ok && result.stepId && result.name) {
    field.savePhoto(result.stepId, result.name);
  }
  const waiter = window.grovePhotoWaiter;
  window.grovePhotoWaiter = undefined;
  window.GroveCamera?.resultReceived?.();
  waiter?.(result);
};

window.groveImport = (text: string) => {
  try {
    field.importJson(JSON.parse(text));
    field.ping(field.data.lastMessage || "Configuration imported.");
  } catch (error) {
    field.ping(error instanceof Error ? error.message : "That isn’t a Grove configuration.");
  }
};

window.groveWalkAction = async (raw: string) => {
  let action = "copy";
  let index = -1;
  try {
    const message = JSON.parse(raw) as { action?: string; index?: number };
    if (message.action === "copy" || message.action === "next") action = message.action;
    if (typeof message.index === "number") index = message.index;
  } catch {
    // Fall back to copying the current value.
  }
  const notes = field.run()?.notes;
  const at = index >= 0 ? index : field.walkIndex;
  if (!notes || at == null || !notes.autofill[at]) {
    window.GroveWalk?.stop();
    window.GroveWalk?.release();
    return;
  }
  if (action === "copy") {
    await copyText(notes.autofill[at]!.value);
    tap();
  }
  field.walkIndex = at + 1 >= notes.autofill.length ? null : at + 1;
  field.view = "notes";
  field.emitPublic();
  window.GroveWalk?.release();
};

field.boot();
const hostTicket = window.groveHost?.context?.ticket;
if (hostTicket) field.useHostTicket(hostTicket);
render(<App />, document.getElementById("app")!);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
