import { useField } from "./hooks";
import { History, Home, NotesScreen, RunScreen, SyncScreen } from "./screens";
import { field } from "./store";

export function App() {
  const store = useField();
  const immersive = store.view === "run" || store.view === "notes";

  return (
    <div class={immersive ? "app immersive" : "app"}>
      {store.view === "home" && <Home />}
      {store.view === "run" && <RunScreen />}
      {store.view === "notes" && <NotesScreen />}
      {store.view === "history" && <History />}
      {store.view === "sync" && <SyncScreen />}
      {!immersive && (
        <nav>
          <button class={store.view === "home" ? "on" : ""} onClick={() => field.show("home")}>Trees</button>
          <button class={store.view === "history" ? "on" : ""} onClick={() => field.show("history")}>History</button>
          <button class={store.view === "sync" ? "on" : ""} onClick={() => field.show("sync")}>Cable</button>
        </nav>
      )}
      {store.toast && <div class="toast">{store.toast}</div>}
    </div>
  );
}
