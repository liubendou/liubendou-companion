import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { PeekOverlay } from "./components/PeekOverlay";
import { StickyNoteOverlay } from "./components/StickyNoteOverlay";
import { RoamerOverlay } from "./components/RoamerOverlay";

const MusicStageApp = React.lazy(() => import("./stage/MusicStageApp"));
const DynamicIslandOverlay = React.lazy(() => import("./components/DynamicIslandOverlay"));
const PrankOverlay = React.lazy(() => import("./components/PrankOverlay"));
const RoomWallpaperView = React.lazy(() => import("./components/RoomWallpaperView"));

const mode = new URLSearchParams(window.location.search).get("mode");

const Root: React.FC = () => {
  if (mode === "peek") return <PeekOverlay />;
  if (mode === "note") return <StickyNoteOverlay />;
  if (mode === "roamer") return <RoamerOverlay />;
  if (mode === "stage") {
    return (
      <Suspense fallback={<div className="flex h-screen w-screen items-center justify-center bg-[#060913] text-xs text-amber-100/70">正在点亮声色舞台…</div>}>
        <MusicStageApp />
      </Suspense>
    );
  }
  if (mode === "island") {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
        <DynamicIslandOverlay />
      </Suspense>
    );
  }
  if (mode === "prank") {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
        <PrankOverlay />
      </Suspense>
    );
  }
  if (mode === "wallpaper") {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-[#09060e]" />}>
        <RoomWallpaperView />
      </Suspense>
    );
  }
  return <App />;
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
