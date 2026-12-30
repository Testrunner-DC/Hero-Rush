import type { AdminOverview } from "../../transport/http/adminApi";
import type { Translate } from "../../i18n/locale";

type Role=AdminOverview["role"];
export function navigation(role:Role,t:Translate){
  const entries:{group:string;label:string;path:string}[]=[];
  function add(group:string,path:string,label:string,allow?:Role){
    if(!allow||role==="owner"||role===allow)entries.push({group,label,path});
  }
  const home=t("Workbench","工作台","หน้าหลัก"),data=t("Analytics","数据分析","วิเคราะห์"),
    players=t("Players","玩家管理","ผู้เล่น"),rules=t("Cards & rules","卡牌与规则","การ์ดและกฎ"),
    system=t("System","系统管理","ระบบ");
  add(home,"",home);
  add(data,"operations/global",t("Overview","全局数据","ภาพรวม"),"operations");
  add(data,"operations/cards",t("Card analysis","卡牌分析","วิเคราะห์การ์ด"),"operations");
  add(data,"matches/archive",t("Match archive","对局档案","คลังการแข่งขัน"),"referee");
  add(players,"players/accounts",t("Accounts","账号管理","บัญชี"),"support");
  add(players,"players/ranked",t("Rank review","排位复核","ตรวจสอบอันดับ"),"referee");
  add(rules,"cards/effects",t("Effects & rulings","卡效与裁定","เอฟเฟกต์และคำตัดสิน"),"effects");
  add(rules,"cards/prints",t("Alternate prints","异画权限","สิทธิ์ภาพพิเศษ"),"owner");
  add(t("Game operations","游戏运营","จัดการเกม"),"seasons",t("Season settings","赛季设置","ตั้งค่าฤดูกาล"),"operations");
  add(t("Game operations","游戏运营","จัดการเกม"),"rewards",t("Rewards & exchange","任务与兑换","ภารกิจและการแลก"),"owner");
  add(t("Tournaments","赛事管理","การแข่งขัน"),"tournaments",t("Referee desk","赛程与裁决","ผู้ตัดสิน"),"referee");
  add(t("Site","站点内容","เว็บไซต์"),"site/notice",t("Maintenance","维护公告","การบำรุงรักษา"),"operations");
  add(t("Site","站点内容","เว็บไซต์"),"site/broadcast",t("Ranked news","排位广播","ข่าวจัดอันดับ"),"operations");
  add(t("Quality","质量管理","คุณภาพ"),"issues",t("Issue desk","反馈与回归","รายงานปัญหา"),"referee");
  add(system,"system/health",t("Service health","运行态势","สถานะระบบ"),"operations");
  add(system,"system/audit",t("Audit trail","操作审计","ประวัติการจัดการ"),"operations");
  return entries;
}
