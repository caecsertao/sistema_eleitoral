import React from "react";
import { createRoot } from "react-dom/client";
import Commission from "./components/Commission";
import App from "./VoterApp";
import "./style.css";
createRoot(document.getElementById("root")).render(
  /^\/comissao\/?$/.test(location.pathname) ? <Commission /> : <App />,
);
