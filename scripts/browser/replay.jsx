import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/index.css";
import { BrowserRouter } from "react-router-dom";
import { AuthContext } from "../../src/contexts/AuthContext";
import { LocaleProvider } from "../../src/i18n/locale";
import ReplayPage from "../../src/pages/ReplayPage.tsx";
const h = React.createElement;
const demo = {session: {access_token: "synthetic-local-test"}, user: {id: "demo"}};
ReactDOM.createRoot(document.getElementById("root")).render(
  h(BrowserRouter, null, h(AuthContext.Provider, {value: demo}, h(LocaleProvider, null, h(ReplayPage))))
);
