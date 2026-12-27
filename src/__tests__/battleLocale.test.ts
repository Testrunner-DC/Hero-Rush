import { describe, expect, it } from "vitest";
import { battleError, battleLabel, battlePrompt, operationLabel, sandboxLogLabel } from "../i18n/battle";
import { translator } from "../i18n/locale";

describe("localized battle display", () => {
  it.each(["zh", "en", "th"] as const)("keeps technical details out of %s player notices", (locale) => {
    const t = translator(locale);
    for (const message of [
      "STALE_REVISION：命令基于过期状态",
      "服务器返回了无效 JSON",
      "服务器返回了无法解析的 V2 沙盒消息",
      "无法连接 V2 权威沙盒服务",
      "EFFECT_NOT_IMPLEMENTED：该卡效果尚未进入 V2 可用卡池",
      "UNKNOWN_CODE: private trace id=42",
      "STATE_INVARIANT_VIOLATION：private trace id=42",
      "INVALID_ATOMIC_OPERATION：private trace id=42",
      "SANDBOX_COMMAND_FAILED：private trace id=42",
      "TypeError: Request failed",
    ]) {
      const text = battleError(message, t);
      expect(text.length).toBeGreaterThan(3);
      expect(text).not.toMatch(/V2|服务器|命令|协议|权威|JSON|server|trace|TypeError|เซิร์ฟเวอร์|[A-Z]+_[A-Z]+/i);
    }
    expect(battleError("INVALID_TARGET：基地区已满", t)).toBe(battleLabel("基地区已满", t));
  });

  it.each(["zh", "en", "th"] as const)("describes only the available target group in %s", locale => {
    const t = translator(locale);
    const character = battlePrompt({ kind: "EFFECT_TARGETS", prompt: "选择敌方场上 1 张 Lv3 角色撤退", min: 1, max: 1 }, t);
    const covers = battlePrompt({ kind: "EFFECT_TARGETS", prompt: "选择敌方基地 3 张盖卡撤退", min: 3, max: 3 }, t);
    expect(character).toContain("Lv3");
    expect(character).not.toMatch(/盖卡|face-down|การ์ดคว่ำ/);
    expect(covers).toMatch(/盖卡|face-down|การ์ดคว่ำ/);
    expect(covers).toContain("3");
    expect(covers).not.toContain("Lv");
    if (locale !== "zh") expect(character + covers).not.toMatch(/\p{Script=Han}/u);
  });

  it.each(["zh", "en", "th"] as const)("keeps placement, reveal and paired target instructions specific in %s", locale => {
    const t = translator(locale);
    const prompts = [
      ["选择撤退区 1 张 Lv2 或以下黄色角色及其放置战区", 2, 2, /yellow.*Lv2.*Retreat.*Battle zone/, /สีเหลือง.*Lv2.*กองถอยทัพ.*เขตต่อสู้/],
      ["选择手牌 Lv4 或以下【钢铁侠】和我方先锋角色互相替换", 2, 2, /Vanguard.*Lv4.*Iron Man.*hand/, /แนวหน้า.*ไอรอนแมน.*Lv4.*มือ/],
      ["选择双方战区各 1 张 Lv 相同的角色移回各自卡组顶", 2, 2, /same Lv.*each.*top/, /Lv เท่ากัน.*ฝ่ายละ 1.*บนสุด/],
      ["选择我方撤退区 1 张角色移回卡组底", 1, 1, /Retreat.*bottom/, /กองถอยทัพ.*ใต้เด็ค/],
      ["选择你自己的 1 张手牌盖放进基地", 1, 1, /your hand.*face down.*your Base/, /มือของคุณ.*คว่ำ.*ฐานของคุณ/],
      ["展示 1 张红色手牌", 1, 1, /^Reveal 1 red card from your hand\.$/, /^แสดงการ์ดสีแดงจากมือของคุณ 1 ใบ$/],
      ["展示 1 张红色手牌，若与此卡 Lv 相同，同时选择其放置战区", 1, 2, /red.*Lv.*Battle zone/, /สีแดง.*Lv.*เขตต่อสู้/],
      ["裁剪此卡，选择虚空区 1 张 Lv3【蜘蛛侠】及放置位置（战区或基地）", 2, 2, /Prune.*Lv3.*Spider-Man.*Void.*Battle zone.*Base/, /ตัด.*Lv3.*สไปเดอร์แมน.*วอยด์.*เขตต่อสู้.*ฐาน/],
      ["选择撤退区另一张【奥创】及其放置战区，如此做后盖放全部手牌", 2, 2, /Ultron.*Retreat.*Battle zone.*entire hand.*face down/, /อัลตรอน.*กองถอยทัพ.*เขตต่อสู้.*ทั้งหมด.*คว่ำ/],
      ["选择敌方战区 1 张角色降低战力", 1, 1, /enemy.*Battle zone.*Power/, /ศัตรู.*สนามรบ.*พลัง/],
      ["仅舍弃卡组顶 2 张卡", 0, 0, /Discard.*top 2/, /ทิ้ง.*บนสุด.*2 ใบ/],
      ["选择己方 Lv 最高角色和敌方 Lv 最低角色各 1 张移回手牌", 2, 2, /highest-Lv.*lowest-Lv.*hands/, /Lv สูงสุด.*Lv ต่ำสุด.*มือ/],
    ] as const;
    for (const [prompt, min, max, en, th] of prompts) {
      const text = battlePrompt({ kind: "EFFECT_TARGETS", min, max, prompt }, t);
      if (locale === "zh") expect(text).toBe(prompt);
      else {
        expect(text, prompt).toMatch(locale === "en" ? en : th);
        expect(text).not.toMatch(/\p{Script=Han}/u);
      }
    }
  });

  it("keeps printed keyword names distinct from action prompts", () => {
    const en = translator("en");
    expect(battleLabel("空袭", en)).toBe("AIR STRIKE");
    expect(battleLabel("拦截", en)).toBe("BLOCK");
    expect(battleLabel("连击", en)).toBe("DOUBLE ATTACK");
  });

  it.each(["zh", "en", "th"] as const)("explains optional placements and the six-card base choice in %s", locale => {
    const t = translator(locale);
    const hint = (prompt: string, min: number, max: number) =>
      battlePrompt({ kind: "EFFECT_TARGETS", choiceKind: "mixed", min, max, prompt }, t);
    expect(hint("选择基地全部 6 张卡撤退，再选择己方空战区或腾出的基地明置此卡", 7, 7)).toContain("6");
    const optional = hint("选择 1 张己方场上 Lv3【复仇者联盟】角色撤退；也可同时选择 1 张合法手牌及放置战区", 1, 3);
    expect(optional).toContain("Lv3");
    expect(optional).not.toContain("1–3");
    if (locale !== "zh") expect(optional).not.toMatch(/\p{Script=Han}/u);
  });

  it.each(["en", "th"] as const)("localizes decisions, sandbox notices and errors for %s", (locale) => {
    const t = translator(locale);
    const prompt = "选择战区中符合条件的卡牌";
    const choice = Object.freeze({ prompt, kind: "EFFECT_TARGETS", min: 1, max: 3 } as const);
    expect(battlePrompt(choice, t)).toContain("1–3");
    expect(battlePrompt(choice, translator("zh"))).toBe(prompt);
    expect(battlePrompt({ ...choice, kind: "SUMMON_PAYMENT", requiredLevel: 6 }, t)).toContain("6");
    const notices = [
      battlePrompt({ ...choice, kind: "OPTIONAL_EFFECT" }, t),
      battlePrompt({ ...choice, kind: "DISCARD_TO_LIMIT" }, t),
      battleError("STALE_REVISION：命令基于过期状态", t),
      battleError("私人房间不存在或已经开始", t, "ROOM_NOT_FOUND"),
      battleError("未识别的服务器错误", t, "UNKNOWN"),
      sandboxLogLabel("双方跳过调度", t),
      sandboxLogLabel("沙盒 · 拒绝 INVALID_TARGET", t),
      operationLabel({ kind: "DRAW", label: "抽牌" }, t),
    ];
    for (const notice of notices) {
      expect(notice).not.toMatch(/\p{Script=Han}/u);
      expect(notice).toMatch(locale === "en" ? /[A-Za-z]/ : /\p{Script=Thai}/u);
    }
  });
});
