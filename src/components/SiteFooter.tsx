import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import { useChangeLog } from "./ChangeLog";
import SupportEntry from "./support/SupportEntry";
import "./siteFooter.css";

export default function SiteFooter() {
  const { t } = useLocale();
  const log = useChangeLog();
  return <footer className="hra-site-footer">
    <p><strong>HeroRushArena</strong>{t(
      " is an unofficial, non-commercial fan project. It is independent of Marvel and the publishers of Marvel – Hero Rush, and is not endorsed by them.",
      "（斗界竞技场）是玩家自建的非官方、非商业对战平台，与 Marvel 及《超英击战》发行方无隶属关系，未获其官方背书。",
      " เป็นเว็บไซต์เล่นการ์ดที่แฟนเกมจัดทำขึ้นโดยไม่แสวงหากำไร ไม่ใช่เว็บไซต์ทางการ ไม่สังกัดและไม่ได้รับการรับรองจาก Marvel หรือผู้จัดจำหน่าย Marvel – Hero Rush"
    )}</p>
    <p>{t(
      "Marvel characters and marks © MARVEL. Game names, card text, logos and artwork belong to their respective rights holders.",
      "漫威角色及标识 © MARVEL。《超英击战》名称、卡名、卡牌文本、标志及美术作品归各自权利人所有。",
      "ตัวละครและเครื่องหมายของ Marvel © MARVEL ชื่อเกม ชื่อการ์ด ข้อความ โลโก้และภาพประกอบเป็นของเจ้าของสิทธิ์แต่ละราย"
    )}</p>
    <nav aria-label={t("Site information","站点信息","ข้อมูลเว็บไซต์")}>
      <SupportEntry />
      <button type="button" data-site-changes aria-haspopup="dialog" onClick={log.open}>{log.title}</button>
      <Link to="/terms">{t("Terms of Service","服务条款","ข้อกำหนดการใช้บริการ")}</Link>
      <Link to="/privacy">{t("Privacy Policy","隐私政策","นโยบายความเป็นส่วนตัว")}</Link>
      <a href="/THIRD_PARTY_NOTICES.txt">{t("Open-source credits","开源致谢","เครดิตโอเพนซอร์ส")}</a>
    </nav>
  </footer>;
}
