import React from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "sonner";
import "./index.css";
import { App } from "./App";
import { PeekOverlay } from "./components/PeekOverlay";
import { StickyNoteOverlay } from "./components/StickyNoteOverlay";
import { RoamerOverlay } from "./components/RoamerOverlay";

const mode = new URLSearchParams(window.location.search).get("mode");

const Root: React.FC = () => {
  if (mode === "peek") return <PeekOverlay />;
  if (mode === "note") return <StickyNoteOverlay />;
  if (mode === "roamer") return <RoamerOverlay />;
  return (
    <>
      <App />
      <Toaster position="top-center" theme="dark" richColors />
    </>
  );
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
