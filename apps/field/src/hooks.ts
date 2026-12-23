import { useEffect, useState } from "preact/hooks";
import { field } from "./store";

export function useField() {
  const [tick, setTick] = useState(0);
  useEffect(() => field.subscribe(() => setTick((value) => value + 1)), []);
  void tick;
  return field;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function tap() {
  navigator.vibrate?.(12);
}
