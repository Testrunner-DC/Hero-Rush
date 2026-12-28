import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/index.css";
import { LocaleProvider } from "../../src/i18n/locale";
import RankedPanel from "../../src/components/battle-v2/RankedPanel.tsx";
const h = React.createElement;
ReactDOM.createRoot(document.getElementById("root")).render(
  h(LocaleProvider, null, h(RankedPanel, {token: "local-test"})));
