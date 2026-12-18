import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { PeekOverlay } from "./components/PeekOverlay";
import { StickyNoteOverlay } from "./components/StickyNoteOverlay";
import { RoamerOverlay } from "./components/RoamerOverlay";

// 独立懒加载 Chunk：未打开对应窗口时主窗口零解析、零显存/内存开销
const MusicStageApp = React.lazy(() => import("./stage/MusicStageApp"));
const DynamicIslandOverlay = React.lazy(() => import("./components/DynamicIslandOverlay"));
const PrankOverlay = React.lazy(() => import("./components/PrankOverlay"));
const RoomWallpaperView = React.lazy(() => import("./components/RoomWallpaperView"));

class SubWindowErrorBoundary extends React.Component<
  { label: string; children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { label: string; children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#0b0912]/95 p-6 text-center text-rose-100 select-text">
          <div className="text-sm font-semibold text-amber-200">{this.props.label}加载失败</div>
          <pre className="max-w-full overflow-auto rounded-lg border border-rose-400/30 bg-black/50 px-3 py-2 text-[11px] text-rose-200">
            {this.state.error}
          </pre>
          <button
            onClick={() => window.close()}
            className="cursor-pointer rounded-full border border-white/20 bg-white/10 px-4 py-1 text-xs text-white hover:bg-white/20"
          >
            关闭窗口
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const mode = new URLSearchParams(window.location.search).get("mode");

const Root: React.FC = () => {
  if (mode === "peek") return <PeekOverlay />;
  if (mode === "note") return <StickyNoteOverlay />;
  if (mode === "roamer") return <RoamerOverlay />;
  if (mode === "stage") {
    return (
      <SubWindowErrorBoundary label="声色舞台">
        <Suspense
          fallback={
            <div className="flex h-screen w-screen items-center justify-center bg-[#060913] text-xs text-amber-100/70">
              正在点亮声色舞台…
            </div>
          }
        >
          <MusicStageApp />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  if (mode === "island") {
    return (
      <SubWindowErrorBoundary label="灵动岛">
        <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
          <DynamicIslandOverlay />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  if (mode === "prank") {
    return (
      <SubWindowErrorBoundary label="桌面浮窗">
        <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
          <PrankOverlay />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  if (mode === "wallpaper") {
    return (
      <SubWindowErrorBoundary label="阁楼壁纸">
        <Suspense fallback={<div className="h-screen w-screen bg-[#09060e]" />}>
          <RoomWallpaperView />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  return <App />;
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
