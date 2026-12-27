import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import { HeroLineup } from "../design/HeroLineup";
import "./welcome.css";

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
  return <div className="hra-welcome">
    <section className="hra-cover">
      <HeroLineup />
      <div className="hra-cover-copy">
        <span className="hra-stripline">{t("Card battle arena", "超英击战 · 斗界竞技场", "สังเวียนการ์ด")}</span>
        <h1 className="hra-wordmark"><img src="/hra.svg" width="528" height="232" alt="HeroRushArena" /></h1>
        <p>{t("The world is in peril. We need heroes.", "世界危在旦夕，我们需要英雄。", "โลกกำลังตกอยู่ในอันตราย เราต้องการฮีโร่")}</p>
        <div className="hra-launch">
          <Link to="/battle">{t("Play now", "进入对战", "เริ่มเล่น")}<Arrow /></Link>
          <Link to="/builder">{t("Build a deck", "创建卡组", "สร้างเด็ค")}</Link>
        </div>
      </div>
    </section>
    <section className="hra-explore">
      <h2>{t("Explore the game", "探索游戏", "สำรวจเกม")}</h2>
      <div className="hra-shortcuts">
        {links.map(item => <Link key={item.to} to={item.to}>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={item.icon}/></svg>
          <strong>{item.title}</strong>
          <span>{item.hint}</span>
          <Arrow />
        </Link>)}
      </div>
      <footer>
        <span>{t("Fan project · Latest official rules, English preferred for the same edition", "玩家自建项目 · 最新官方规则优先，同版优先英文", "โปรเจกต์แฟนเกม · ยึดกฎล่าสุด หากเป็นรุ่นเดียวกันให้ใช้ภาษาอังกฤษ")}</span>
        <a href="/THIRD_PARTY_NOTICES.txt">{t("Open-source credits", "开源致谢", "เครดิตโอเพนซอร์ส")}</a>
      </footer>
    </section>
  </div>;
}
