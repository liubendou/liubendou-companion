import { useEffect, useRef } from "react";
import { listen, type Event, type UnlistenFn } from "@tauri-apps/api/event";

export type TauriEventMap = Record<string, (event: Event<any>) => void>;

/**
 * 并发注册多个 Tauri 事件监听器，并带有严格卸载竞态防护（disposed flag）：
 * - 并行 Promise.all 注册，避免串行 await 导致后序事件漏接
 * - 若组件在 listen Promise resolve 前已卸载，立即调用 u() 释放，杜绝监听器泄漏
 * - 通过最新 handler ref 转发，避免因外层内联回调重渲染导致反复解绑/重绑
 */
export function useTauriEvents(handlers: TauriEventMap, enabled = true): void {
  const handlersRef = useRef<TauriEventMap>(handlers);
  handlersRef.current = handlers;

  const eventNamesKey = Object.keys(handlers).sort().join("\0");

  useEffect(() => {
    if (!enabled || !eventNamesKey) return;
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const names = eventNamesKey.split("\0").filter(Boolean);

    void Promise.all(
      names.map(async (name) => {
        try {
          const unlisten = await listen(name, (ev) => {
            if (disposed) return;
            handlersRef.current[name]?.(ev);
          });
          if (disposed) {
            unlisten();
          } else {
            unlisteners.push(unlisten);
          }
        } catch {
          // 非 Tauri WebView 预览环境静默跳过
        }
      })
    );

    return () => {
      disposed = true;
      while (unlisteners.length > 0) {
        const fn = unlisteners.pop();
        try {
          fn?.();
        } catch {
          // ignore
        }
      }
    };
  }, [enabled, eventNamesKey]);
}
