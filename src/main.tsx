import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

// 全窗口独立懒加载 Chunk：子窗口绝不解析 2600+ 行主窗口 App 与 GSAP，主窗口也不解析未打开的子窗口
const App = React.lazy(() => import("./App").then((m) => ({ default: m.App })));
const PeekOverlay = React.lazy(() =>
  import("./components/PeekOverlay").then((m) => ({ default: m.PeekOverlay }))
);
const StickyNoteOverlay = React.lazy(() =>
  import("./components/StickyNoteOverlay").then((m) => ({ default: m.StickyNoteOverlay }))
);
const RoamerOverlay = React.lazy(() =>
  import("./components/RoamerOverlay").then((m) => ({ default: m.RoamerOverlay }))
);
const MusicStageApp = React.lazy(() => import("./stage/MusicStageApp"));
const DynamicIslandOverlay = React.lazy(() => import("./components/DynamicIslandOverlay"));
const PrankOverlay = React.lazy(() => import("./components/PrankOverlay"));
const RoomWallpaperView = React.lazy(() => import("./components/RoomWallpaperView"));
const StudioApp = React.lazy(() => import("./components/StudioApp"));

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
  if (mode === "peek") {
    return (
      <SubWindowErrorBoundary label="边缘探头">
        <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
          <PeekOverlay />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  if (mode === "note") {
    return (
      <SubWindowErrorBoundary label="离座便签">
        <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
          <StickyNoteOverlay />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  if (mode === "roamer") {
    return (
      <SubWindowErrorBoundary label="桌面分身">
        <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
          <RoamerOverlay />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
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
  if (mode === "studio") {
    return (
      <SubWindowErrorBoundary label="控制中心">
        <Suspense
          fallback={
            <div className="flex h-screen w-screen items-center justify-center bg-[#0a0811] text-xs text-amber-100/70">
              正在打开控制中心与记忆档案…
            </div>
          }
        >
          <StudioApp />
        </Suspense>
      </SubWindowErrorBoundary>
    );
  }
  return (
    <SubWindowErrorBoundary label="六本豆主界面">
      <Suspense fallback={<div className="h-screen w-screen bg-transparent" />}>
        <App />
      </Suspense>
    </SubWindowErrorBoundary>
  );
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
