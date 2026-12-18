import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "sonner";
import "./index.css";
import { App } from "./App";
import { PeekOverlay } from "./components/PeekOverlay";
import { StickyNoteOverlay } from "./components/StickyNoteOverlay";
import { RoamerOverlay } from "./components/RoamerOverlay";

const MusicStageApp = React.lazy(() => import("./stage/MusicStageApp"));

const mode = new URLSearchParams(window.location.search).get("mode");

const Root: React.FC = () => {
  if (mode === "peek") return <PeekOverlay />;
  if (mode === "note") return <StickyNoteOverlay />;
  if (mode === "roamer") return <RoamerOverlay />;
  if (mode === "stage") {
    return (
      <Suspense
        fallback={
          <div className="flex h-screen w-screen items-center justify-center bg-[#060913] text-xs text-amber-100/70">
            正在点亮声色舞台…
          </div>
        }
      >
        <MusicStageApp />
      </Suspense>
    );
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
