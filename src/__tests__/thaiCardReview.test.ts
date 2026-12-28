import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardTextFor } from "../i18n/cardText";
import type { CardDatabase } from "@hero-rush/game-core/card";

const catalog = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const characters = catalog.cards.filter(card => card.card_type === 1);
const byNo = new Map(characters.map(card => [card.card_no, card]));
const thai = (no: string) => cardTextFor("th", byNo.get(no)!).effect;

const zones: Record<string, string> = {
  FIELD: "สนาม", "BATTLE ZONE": "สนามรบ", BASE: "ฐาน", RETREAT: "กองถอยทัพ",
  Void: "วอยด์", HAND: "มือ", VANGUARD: "แนวหน้า", FLANK: "ปีก", REAR: "แนวหลัง",
};
const limits: Record<string, string> = {
  "": "", "once per turn": " เทิร์นละครั้ง", "twice per turn": " เทิร์นละสองครั้ง",
};
const headings = /((?:COUNTER · )?(?:TRIG|AUTO|ACTI|COUNTER))\s*\[([^\]]+)\]/g;

// A name condition must still be recognizable in the visible Thai card titles.
// This table is only a localization check; game rules use the shared catalog.
const nameFragments = [
  ["Buster", "บัสเตอร์"],
  ["Hulk Buster", "ฮัลค์บัสเตอร์"],
  ["Archenemy", "คู่ปรับ"],
  ["Ultron", "อัลตรอน"],
  ["Iron Man", "ไอรอนแมน"],
  ["Wasp", "วอสป์"],
  ["Invisible Woman", "อินวิซิเบิลวูแมน"],
  ["Captain America", "กัปตันอเมริกา"],
  ["Ant-Man", "แอนท์แมน"],
  ["Gwen", "เกวน"],
  ["Spider-Man", "สไปเดอร์แมน"],
  ["Knull", "นัลล์"],
  ["Ghost-Spider", "โกสต์สไปเดอร์"],
  ["Loki", "โลกิ"],
  ["Daredevil", "แดร์เดวิล"],
  ["Hulk", "ฮัลค์"],
  ["Scarlet Witch", "สการ์เล็ตวิตช์"],
  ["Mr.Fantastic", "มิสเตอร์แฟนตาสติก"],
  ["Vision", "วิชั่น"],
  ["Nick Fury", "นิค ฟิวรี"],
  ["Star-Lord", "สตาร์ลอร์ด"],
  ["Captain Marvel", "กัปตันมาร์เวล"],
  ["Hela", "เฮลา"],
  ["Doctor Doom", "ด็อกเตอร์ดูม"],
  ["Doombot", "ดูมบอต"],
] as const;

describe("Thai card summaries", () => {
  it("keeps heading order, source zones and per-turn limits across prints", () => {
    for (const card of characters) {
      const en = cardTextFor("en", card).effect;
      const th = cardTextFor("th", card).effect;
      const translated = Array.from(en.matchAll(headings), ([, kind, scope]) => {
        const [zone, limit = ""] = scope.split(", ");
        return kind + " [" + zones[zone] + limits[limit] + "]";
      });
      expect(Array.from(th.matchAll(headings), m => m[0]), card.id).toEqual(translated);
      expect(th, card.id).not.toContain("หากทำได้");
    }
  });

  it("keeps name matches and exclusions discoverable on both sides of each translation", () => {
    const texts = [...byNo.values()].map(card => ({
      no: card.card_no, en: cardTextFor("en", card), th: cardTextFor("th", card),
    }));
    for (const [en, th] of nameFragments) {
      for (const part of ["name", "effect"] as const) {
        const matches = texts.filter(t => t.en[part].includes(en)).map(t => t.no);
        expect(matches.length, en + " " + part).toBeGreaterThan(0);
        expect(texts.filter(t => t.th[part].includes(th)).map(t => t.no), th + " " + part).toEqual(matches);
      }
    }
  });

  it("distinguishes exact counts, fight steps and the duration on separate Hawkeye prints", () => {
    expect(thai("BP02-024")).toContain("มือ 4 ใบพอดี");
    expect(thai("BP02-027")).toContain("ฐานของคุณ 4 ใบพอดี");
    expect(thai("BP02-048")).toContain("ข้ามขั้นตอนตอบโต้ในการต่อสู้");
    expect(thai("PB02-004")).toContain("6500 พอดี");
    expect(thai("LP01-056")).toContain("−X000");
    expect(thai("LP01-056")).not.toContain("เทิร์นนี้");
    expect(thai("SD04-002")).toContain("เทิร์นนี้");
  });

  it("keeps all reviewed BATTLE-BASE effects distinct from ordinary battle movement", () => {
    for (const no of [
      "BP02-008", "BP02-021", "BP02-035", "BP01-062", "BP01-085", "BP01-103", "BP01-111", "BP01-113", "BP01-114", "BP01-116", "BP01-118",
      "SP01-054", "SP01-055", "SP01-056", "SP01-060", "SP01-068", "SP01-072", "EB01-008",
      "SD03-003", "SD03-005", "SD03-007", "SD04-006", "SD04-007",
    ]) {
      expect(thai(no), no).toMatch(/ย้าย.*(?:ฐานกับสนามรบ|สนามรบกับฐาน|สนามรบไปฐาน)/);
    }
  });

  it("preserves the BP02 timing, costs, thresholds and targets in Thai", () => {
    expect(thai("BP02-006")).toMatch(/เทิร์นละครั้ง.+ฝ่ายตรงข้ามเข้าสนาม.+−1000.+หากทำเช่นนั้น.+\+1000/);
    expect(thai("BP02-019")).toMatch(/เครื่องจักร Lv4 ขึ้นไปทุกใบ.+R\+X.+จำนวนตัวละครในสนามรบ/);
    expect(thai("BP02-035")).toMatch(/UNIQUE.*\nCOUNTER.+ACTI.+เทิร์นละครั้ง.+ทิ้ง.+หากทำเช่นนั้น.+สนามรบกับฐาน 1 ครั้ง/);
    expect(thai("BP02-038")).toMatch(/ถูกทิ้งด้วยเอฟเฟกต์.+อาจสุ่มการ์ดคว่ำ 2 ใบ/);
    expect(thai("BP02-055")).toMatch(/จากการเรียก.+อาจคืนตัวละครสีส้ม Lv5 ขึ้นไป.+กองถอยทัพ.+ขึ้นมือ/);
    expect(thai("BP02-060")).toMatch(/กองถอยทัพจากสนาม.+อาจทิ้ง.+หากทำเช่นนั้น.+บนสุดของเด็ค/);
    expect(thai("BP02-062")).toMatch(/เข้ากองถอยทัพ ตัวละคร 1 ใบในสนามฝ่ายตรงข้าม.+−1000.+เทิร์นนี้/);
    expect(thai("BP02-065")).toMatch(/อาจทิ้ง.+หากทำเช่นนั้น.+Lv4 หรือต่ำกว่า.+R0.+สนามรบฝ่ายตรงข้าม/);
    expect(thai("BP02-084")).toMatch(/จากการเรียก.+จั่วการ์ด 1 ใบ หากทำเช่นนั้น สุ่มการ์ดคว่ำ 1 ใบ/);
    expect(thai("BP02-095")).toMatch(/BLOCK.+\nAUTO.+เทิร์นของคุณ.+ไม่เกิน 5 ใบ.+R\+1.+\nAUTO.+เทิร์นฝ่ายตรงข้าม.+ไม่เกิน 5 ใบ.+\+1000/);
    expect(thai("BP02-098")).toMatch(/แนวหลัง.+แนวหน้าฝ่ายตรงข้ามเป็น 0.+−1500/);
    expect(thai("PB02-014")).toMatch(/ทั้งหมดในฐาน.+ไม่เกิน 2 ใบ.+R\+1 ต่อใบ.+\+1000 ต่อใบ/);
  });

  it("keeps expansion effects and the CB01 reprint consistent across locales", () => {
    for (const language of ["zh", "en", "th"] as const) {
      expect(cardTextFor(language, byNo.get("CB01-007")!)).toEqual(cardTextFor(language, byNo.get("PB02-021")!));
    }
    expect(thai("PB02-021")).toMatch(/UNIQUE.+COUNTER.+\nAUTO.+เทิร์นของฝ่ายตรงข้าม.+แนวหน้า.+ใยแมงมุม.+1000\nACTI.+ฐาน เทิร์นละครั้ง.+กองถอยทัพ/);
    expect(thai("PB02-020")).toMatch(/เข้าสนาม.+สนามรบของคุณ.+R\+1.+1000.+เทิร์นนี้/);
    expect(thai("BP02-037")).toMatch(/\[ปีก\].+แนวหน้า.+1000\nAUTO \[แนวหลัง\].+ปีก.+ทุกใบ.+500/);
    expect(thai("BP02-067")).toMatch(/UNIQUE.+คอมโบ.+\nAUTO.+ฝ่ายตรงข้ามมีจุดอ่อน.+2000/);
    expect(thai("BP02-100")).toMatch(/แนวหลังของฝ่ายตรงข้าม.+500.+มนุษย์.+กองถอยทัพของคุณ/);
    expect(thai("SD05-015")).toMatch(/ทิ้งการ์ดจากมือ 1 ใบ หากทำเช่นนั้น.+ฝ่ายตรงข้าม.+1000.+เทิร์นนี้/);
    expect(thai("SD06-014")).toMatch(/เอฟเฟกต์ของคุณ.+จากกองถอยทัพไปวอยด์.+จั่ว 1 ใบ แล้วทิ้งการ์ดจากมือ 1 ใบ/);
  });

  it("separates random set-card removal from chosen characters and preserves optional follow-ups", () => {
    expect(thai("BP01-091")).toMatch(/จำนวนการ์ดในฐาน.+ทิ้งการ์ดจากมือ 1 ใบ.+สุ่มการ์ดคว่ำ.+2 ใบ/);
    expect(thai("BP01-094")).toMatch(/จบเทิร์นของคุณ.+ตัวละคร LvX.+หรือสุ่มการ์ดคว่ำ.+X ใบ.+ไม่ได้โจมตี/);
    expect(thai("BP01-101")).toMatch(/คุณอาจ.+การ์ดในฐาน.+ไม่เกิน 3 ใบ.+คุณอาจ.+Lv เดิมเท่ากับ X.+จากมือ.+สนามรบ/);
    expect(thai("SP01-002")).toMatch(/กำลังจะแนบ.+ให้แสดงตัวละครสีแดง 1 ใบ.+หากแสดงแล้ว.+Lv เท่ากับ.+สนามรบ/);
    expect(thai("SP01-005")).toMatch(/การ์ดทุกใบในสนาม.+บัสเตอร์.+หากทำเช่นนั้น.+สนามรบ.+\nAUTO.+1000.+ตัวละคร.+กองถอยทัพ/);
    expect(thai("SP01-013")).toMatch(/ทุกครั้ง.+สนามรบ.+500.+Lv6.+ในสนามของคุณ/);
    expect(thai("SP01-052")).toMatch(/ทุกครั้ง.+สองเท่า/);
  });

  it("distinguishes the attachment from its host, and intra-battle from battle/base movement", () => {
    expect(thai("BP01-035")).toMatch(/การ์ดแนบอื่นทั้งหมด.+\nTRIG.+ภายในสนามรบ.+1 ครั้ง/);
    expect(thai("LP01-002")).toMatch(/การ์ดแนบใบอื่น.+1 ใบ.+\nAUTO.+ตัวละครที่การ์ดนี้แนบอยู่.+R\+2.+2500/);
    expect(thai("LP01-006")).toContain("การ์ดในฐานของคุณ 1 ใบ");
    expect(thai("LP01-052")).toMatch(/สีน้ำเงิน.+\nAUTO.+R.+ตัวละครที่การ์ดนี้แนบอยู่เป็น 1/);
    expect(thai("LP01-054")).toMatch(/จบเทิร์นของฝ่ายใดก็ตาม.+กองถอยทัพ.+ระหว่างสนามรบกับฐาน 1 ครั้ง/);
    expect(thai("LP01-061")).toMatch(/เทิร์นละครั้ง.+ระหว่างฐานกับสนามรบ 1 ครั้ง/);
    expect(thai("SP01-072")).toMatch(/คุณลักษณะใยแมงมุม.+คู่ปรับ.+จากสนามรบไปฐาน.+1 ครั้ง.+จั่ว 1 ใบ/);
  });

  it("preserves BP02 cost order, printed values and optional recovery", () => {
    expect(thai("BP02-039")).toMatch(/คุณอาจทิ้ง.+จากกองถอยทัพ.+กลับขึ้นมือ/);
    expect(thai("BP02-066")).toMatch(/2 ใบคว่ำ.+หากทำเช่นนั้น.+กลับขึ้นมือ/);
    expect(thai("BP02-089")).toMatch(/เพิ่มขึ้น.+ทุกใบ.+3000 ขึ้นไป.+R\+1/);
    expect(thai("BP02-093")).toMatch(/ดูม.+R เดิมเป็น 0/);
    expect(thai("BP02-096")).toMatch(/Lv2 หรือต่ำกว่า.+จากมือ.+วอยด์.+R ของตัวละครที่ถูกตัด/);
    expect(thai("BP02-099")).toMatch(/วางการ์ดนี้.+ฐาน.+คุณอาจ.+Lv3.+จากวอยด์กลับขึ้นมือ/);
  });

  it("preserves the controller, opponent and name restrictions on BP02", () => {
    expect(thai("BP02-032")).toMatch(/ดูมบอต.+จากมือ.+ด็อกเตอร์ดูม.+จั่ว 1 ใบ/);
    expect(thai("BP02-034")).toMatch(/Lv4 หรือต่ำกว่า.+ฝ่ายใดก็ได้/);
    expect(thai("BP02-041")).toMatch(/ฐานของฝ่ายตรงข้าม.+\nTRIG.+ฝ่ายตรงข้ามเลือก.+Lv สูงสุด/);
    expect(thai("BP02-075")).toMatch(/อย่างน้อย 7 ใบ.+DOUBLE ATTACK\nACTI.+อย่างน้อย 5 ใบ/);
    expect(thai("BP02-091")).toMatch(/ดูมบอต หรือ บัสเตอร์.+3 ใบ.+วางคว่ำ/);
    expect(thai("BP02-092")).toMatch(/ทิ้งการ์ดนี้.+คุณอาจ.+ชื่อต่างจากการ์ดนี้/);
    expect(thai("BP02-094")).toMatch(/Lv3.+กองถอยทัพของฝ่ายตรงข้าม.+ฐานของคุณ.+พลิกการ์ดนี้คว่ำหน้า/);
  });
});
