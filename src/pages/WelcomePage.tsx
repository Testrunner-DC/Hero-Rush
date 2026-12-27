import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";

function Arrow() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 12h17m-7-7 7 7-7 7" /></svg>;
}

export default function WelcomePage() {
  const { t } = useLocale();
  const links = [
    {
      to: "/search", title: t("Card archive", "卡牌图鉴", "คลังการ์ด"),
      hint: t("Search by name, number or effect.", "按名称、卡号或卡效搜索。", "ค้นหาด้วยชื่อ หมายเลข หรือเอฟเฟกต์"),
      icon: "M4 3h12v5M4 3v17h5M7 7h5m7 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0Zm-1.4 3.3 4.1 4.1",
    }, {
      to: "/builder", title: t("Deck builder", "组牌工作台", "จัดเด็ค"),
      hint: t("Build a deck or paste a share code.", "从零组牌，或粘贴分享码导入。", "สร้างเด็คใหม่หรือนำเข้าด้วยรหัส"),
      icon: "m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5",
    }, {
      to: "/plaza", title: t("Deck library", "卡组广场", "คลังเด็ค"),
      hint: t("Explore shared decks and revisit yours.", "浏览分享卡组，管理本地收藏。", "ดูเด็คที่แชร์และจัดการเด็คที่บันทึกไว้"),
      icon: "M3 4h4v16H3zM9 4h4v16H9zM15 6l4-1 3 14-4 1z",
    }, {
      to: "/help", title: t("How to play", "玩法指南", "วิธีเล่น"),
      hint: t("Learn the basics before your first match.", "了解构筑要求和对战流程。", "เรียนรู้กติกาก่อนเริ่มเกมแรก"),
      icon: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6Zm0 0v14",
    },
  ];
  return <div className="h-full overflow-y-auto bg-[#f6f6f5]">
    <section className="relative isolate overflow-hidden bg-[#0e1120] text-white">
      <img src="/illustration.webp" alt="" fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover object-[64%_center] brightness-[1.8] sm:object-right"/>
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0e1120_0%,rgba(14,17,32,.88)_24%,rgba(14,17,32,.36)_64%,transparent_100%)] max-sm:bg-[linear-gradient(30deg,#0e1120_8%,rgba(14,17,32,.82)_45%,rgba(14,17,32,.18))]" />
      <div className="mx-auto flex min-h-[clamp(360px,50vh,580px)] max-w-7xl flex-col items-start justify-center px-6 py-12 sm:px-10">
        <span className="inline-flex items-center gap-3 text-xs font-bold uppercase tracking-[.18em] text-amber-300"><i className="h-0.5 w-8 bg-current"/>{t("Card battle arena", "超英击战 · 斗界竞技场", "สังเวียนการ์ด")}</span>
        <h1 className="mb-4 mt-3 -skew-x-[10deg] text-[clamp(2.25rem,8.8vw,7.25rem)] font-black leading-none tracking-[-.065em] [text-shadow:4px_5px_0_#080a13]" aria-label="HeroRushArena">HeroRush<span className="text-[#ff3341]">Arena</span></h1>
        <p className="max-w-[28rem] text-base font-medium leading-relaxed text-slate-100 sm:text-lg">
          {t("Pick a starter deck and jump into a match. No account required.", "选一副预组，直接开战。游客也能即刻上场。", "เลือกเด็คเริ่มต้นแล้วลงเล่นได้เลย โดยไม่ต้องสมัครบัญชี")}
        </p>
        <div className="mt-7 flex flex-wrap gap-3 text-sm font-bold">
          <Link to="/battle" className="inline-flex items-center gap-4 rounded-md bg-[#df1829] px-6 py-3.5 shadow-md transition hover:bg-red-500">{t("Play now", "进入对战", "เริ่มเล่น")}<Arrow /></Link>
          <Link to="/builder" className="rounded-md border border-white/60 bg-slate-950/50 px-5 py-3.5 transition hover:bg-white hover:text-slate-950">{t("Build a deck", "创建卡组", "สร้างเด็ค")}</Link>
        </div>
      </div>
    </section>
    <section className="mx-auto max-w-7xl px-5 py-8 sm:px-10 sm:py-10">
      <h2 className="mb-5 flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900"><i className="h-5 w-1.5 -skew-x-12 bg-red-600" />{t("Explore the game", "探索游戏", "สำรวจเกม")}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {links.map(item => <Link key={item.to} to={item.to}
          className="group grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 bg-white p-5 shadow-sm transition hover:border-red-300 hover:shadow-md lg:grid-cols-[1fr_auto]">
          <svg className="row-span-2 text-red-700 lg:row-span-1 lg:mb-3" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={item.icon}/></svg>
          <span className="col-start-3 row-span-2 row-start-1 text-stone-400 transition group-hover:translate-x-1 group-hover:text-red-600 lg:col-start-2 lg:row-span-1"><Arrow /></span>
          <strong className="text-lg tracking-tight lg:col-span-2">{item.title}</strong>
          <span className="text-sm leading-6 text-slate-500 lg:col-span-2">{item.hint}</span>
        </Link>)}
      </div>
      <footer className="mt-8 flex flex-wrap justify-between gap-3 border-t border-stone-200 pt-5 text-xs text-slate-500">
        <span>{t("Fan project · Latest official rules, English preferred for the same edition", "玩家自建项目 · 最新官方规则优先，同版优先英文", "โปรเจกต์แฟนเกม · ยึดกฎล่าสุด หากเป็นรุ่นเดียวกันให้ใช้ภาษาอังกฤษ")}</span>
        <a href="/THIRD_PARTY_NOTICES.txt" className="hover:underline">{t("Open-source credits", "开源致谢", "เครดิตโอเพนซอร์ส")}</a>
      </footer>
    </section>
  </div>;
}
