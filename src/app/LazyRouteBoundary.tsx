import { Component, type ErrorInfo, type ReactNode } from "react";

export default class LazyRouteBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error("动态页面加载失败", error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <div className="grid h-full place-items-center bg-stone-950 p-6 text-white" role="alert"><div className="max-w-md text-center"><h2 className="text-lg font-bold">页面模块加载失败</h2><p className="mt-2 text-sm text-white/60">网络或版本切换可能导致模块暂时不可用，游戏状态不会因此改变。</p><button className="mt-4 rounded bg-red-600 px-4 py-2 text-sm font-bold" onClick={() => window.location.reload()}>重新加载</button></div></div>;
  }
}
