// Loaded by the isolated Playwright context only. Vite resolves the same imports as the app.
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { LocaleProvider } from "../../src/i18n/locale";
import {ReplayStats} from "../../src/components/battle-v2/ReplayTools";
import type {ReplayDocumentV2} from "../../src/transport/http/replayApi";
import Battle from "../../src/components/battle-v2/BattleScreenV2";
import "../../src/index.css";
import "../../src/design/shell.css";
import "../../src/design/workspace.css";

const db = await (await fetch("/cards.json")).json();
const root = ReactDOM.createRoot(document.getElementById("root")!);
const commands: unknown[] = [];
Object.assign(window, {
  commands,
  show(view: React.ComponentProps<typeof Battle>["view"], key: string, submitting = false,
       events: React.ComponentProps<typeof Battle>["events"] = [], watching = false,report?:ReplayDocumentV2) {
    root.render(<BrowserRouter><LocaleProvider>
      <Battle resultActions={report?<ReplayStats doc={report} facing={view.viewer} links/>:null} key={key} view={view} db={db} submitting={submitting} events={events} watching={watching}
        onSubmitMulligan={cardIds => commands.push({ type: "SUBMIT_MULLIGAN", cardIds })}
        onSubmitGameCommand={command => commands.push(command)} />
    </LocaleProvider></BrowserRouter>);
  },
});
