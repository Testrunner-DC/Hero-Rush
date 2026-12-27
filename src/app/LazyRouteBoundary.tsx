import { Component, type ErrorInfo, type ReactNode } from "react";

import { useLocale } from "../i18n/locale";

export function RetryPage({ library = false }: { library?: boolean }) {
  const { t } = useLocale();
  return <div className="hra-failure grid h-full place-content-center justify-items-center gap-5 p-6 text-center" role="alert">
    <h2 className="text-xl font-black italic">{library
      ? t("Card library unavailable", "卡库暂时无法加载", "โหลดคลังการ์ดไม่ได้")
      : t("Page unavailable", "页面暂时无法加载", "โหลดหน้าไม่ได้")}</h2>
    <button onClick={() => window.location.reload()}>{t("Retry", "重新加载", "ลองอีกครั้ง")}</button>
  </div>;
}

export default class LazyRouteBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error("动态页面加载失败", error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <RetryPage />;
  }
}
