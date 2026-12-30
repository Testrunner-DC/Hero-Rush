import { reprintNumbers } from "@hero-rush/game-core/client";
import cases from "../../../contracts/card-rulings.v1.json";
import type { Translate } from "../../i18n/locale";

export const statuses = {
  confirmed: "已确认", provisional: "暂行", errata: "勘误", text: "卡文核对", rule: "条文释义",
} as const;

export function rulingLabel(status: string, t: Translate) {
  switch (status) {
    case statuses.confirmed: return t("Confirmed ruling", "已确认裁定", "คำตัดสินยืนยันแล้ว");
    case statuses.errata: return t("Text correction", "卡文勘误", "แก้ไขข้อความ");
    case statuses.text: return t("Card text check", "卡文核对", "ตรวจข้อความการ์ด");
    case statuses.rule: return t("Rule interpretation", "条文释义", "คำอธิบายกฎ");
    default: return t("Provisional ruling", "暂行裁定 · 待答复", "คำตัดสินชั่วคราว");
  }
}

const aliases: Record<string, string> = reprintNumbers;
const numbers = (cards: string[]) => [...new Set([...cards, ...Object.keys(aliases).filter(no => cards.includes(aliases[no]))])];
export const rulings = cases.map(item => ({ ...item, numbers: numbers(item.cards) }));

export function rulingsFor(no: string) {
  return rulings.filter(item => item.numbers.includes(no));
}

const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[-–—]/g, "");
export function indexRulings(name: (no: string) => string) {
  return rulings.map(item => ({
    item,
    text: normalize([...item.numbers, ...item.numbers.map(name), item.source, item.version, item.zh, item.en, item.th].join(" ")),
  }));
}

export function findRulings(index: ReturnType<typeof indexRulings>, params: URLSearchParams) {
  const id = params.get("case");
  const status = Object.entries(statuses).find(([key]) => key === params.get("type"))?.[1];
  const words = normalize(params.get("q") ?? "").trim().split(/\s+/);
  return index.filter(({ item, text }) => id ? item.id === id :
    (!status || item.status === status) && words.every(w => text.includes(w))).map(row => row.item);
}
