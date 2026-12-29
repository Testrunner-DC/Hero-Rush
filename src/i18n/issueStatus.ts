import type { FeedbackCategory, IssueState } from "@hero-rush/protocol";
import type { Translate } from "./locale";

export function feedbackCategory(category: FeedbackCategory, t: Translate) {
  switch (category) {
    case "battle": return t("Battle and matchmaking", "对战与匹配", "การต่อสู้และจับคู่");
    case "cards": return t("Card data", "卡牌资料", "ข้อมูลการ์ด");
    case "decks": return t("Decks", "卡组", "เด็ค");
    case "account": return t("Account and sign-in", "账号与登录", "บัญชีและการเข้าสู่ระบบ");
    case "interface": return t("Interface and display", "界面与显示", "หน้าจอและการแสดงผล");
    case "other": return t("Other", "其他", "อื่น ๆ");
  }
}

export function issueStatus(status: IssueState, t: Translate) {
  switch (status) {
    case "open": return t("New","待处理","รอดำเนินการ");
    case "assigned": return t("In progress","处理中","กำลังดำเนินการ");
    case "retest": return t("Retest","待复测","รอทดสอบซ้ำ");
    case "closed": return t("Closed","已结案","ปิดแล้ว");
    case "merged": return t("Merged","已合并","รวมแล้ว");
  }
}
