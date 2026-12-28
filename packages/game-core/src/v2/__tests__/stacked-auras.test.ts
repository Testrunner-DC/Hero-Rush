import { expect, it } from "vitest";
import { fixture } from "./expansionFixture";
import { traceValueV2 } from "../effects/effectiveValues";

// Every source has a distinct identity, including copies sharing printed names.
// A source may be silenced or leave independently of another granting the same stat.
it.each([
  ["SP01-036", "attachment", "power", 1000],
  ["BP01-023", "attachment", "power", 1000],
  ["SP01-024", "attachment", "power", -1000],
  ["SP01-053", "attachment", "power", -3000],
  ["SP01-007", "attachment", "range", 1],
  ["SP01-037", "attachment", "range", 2],
  ["SP01-028", "attachment", "range", -1],
  ["BP01-086", "ally", "power", 500],
  ["BP01-084", "ally", "range", 1],
  ["BP01-117", "ally", "range", 1],
  ["BP01-079", "ally", "range", 1],
  ["BP01-075", "ally", "level", -1],
  ["BP01-082", "enemy", "power", -500],
  ["BP01-027", "enemy", "power", -1000],
  ["BP01-107", "enemy", "power", -500],
  ["BP01-115", "enemy", "level", -2],
  ["SP01-041", "enemy", "range", -1],
] as const)("%s stacks by instance, including after suppression expires", (no, side, type, amount) => {
  const { state, own, foe, put, putPrinted, stat } = fixture();
  const target = put(no === "BP01-075" ? own.hand : ["BP01-079", "BP01-115"].includes(no) ? own.field.rear : own.field.vanguard);
  state.cards[target].power = 10000;
  state.cards[target].features.push("神奇四侠");
  const owner = side === "enemy" ? foe : own;
  const front = put(foe.field.vanguard, "green", foe);
  state.cards[front].attribute = 4;
  if (no === "BP01-117") state.cards[front].attribute = 2;
  if (no === "BP01-084") {
    put(foe.field.flankLeft, "left", foe);
    put(foe.field.flankRight, "right", foe);
  }
  const start = stat(target, type);
  const attached: string[] = [];
  if (side === "attachment") state.attachments[target] = attached;
  const add = (slot: string[]) => {
    const id = putPrinted(side === "attachment" ? attached : slot, no, owner);
    if (no === "SP01-041") put(state.attachments[id] = [], "extra", foe);
    return id;
  };
  const first = add(owner.field.flankLeft);
  const second = add(owner.field.flankRight);
  expect(stat(target, type)).toBe(start + amount * 2);
  for (const id of [first, second]) {
    state.usage.suppressedCardIds = [id];
    expect(stat(target, type)).toBe(start + amount);
  }
  state.usage.suppressedCardIds = [];
  expect(stat(target, type)).toBe(start + amount * 2);
});

it("two identical replacement effects retain both identities for 301.41.o", () => {
  const { state, own, put, putPrinted, stat } = fixture();
  const target = put(own.field.vanguard);
  const first = putPrinted(own.field.flankLeft, "BP01-097");
  const second = putPrinted(own.field.flankRight, "BP01-097");
  expect(traceValueV2(state, target, "range").replacements.map(r => r.sourceCardId)).toEqual([first, second]);
  expect(stat(target, "range")).toBe(3);
});

it("BP01-031 supplies both wing bonuses for every active source", () => {
  const { state, own, put, putPrinted, stat } = fixture();
  const target = put(own.field.flankRight);
  state.cards[target].name = "奥创";
  putPrinted(own.field.flankLeft, "BP01-031");
  putPrinted(own.field.vanguard, "BP01-031");
  expect([stat(target, "power"), stat(target, "range")]).toEqual([7000, 5]);
});
