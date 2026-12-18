import React from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "sonner";
import "./index.css";
import { App } from "./App";
import { PeekOverlay } from "./components/PeekOverlay";
import { StickyNoteOverlay } from "./components/StickyNoteOverlay";

const mode = new URLSearchParams(window.location.search).get("mode");

const Root: React.FC = () => {
  if (mode === "peek") {
    return <PeekOverlay />;
  }
  if (mode === "note") {
    return <StickyNoteOverlay />;
  }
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
