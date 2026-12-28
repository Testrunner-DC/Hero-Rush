import { effectNumberV2, type CardDatabase } from "@hero-rush/game-core";

type Labels = { zh: string; en: string; th: string };
export const RANKED_ARCHETYPE_VERSION_V2 = 1;
export type RankedDeckClassificationV2 = {
  version: number;
  id: string;
  colors: number[];
};
type Signature = {
  id: string;
  name: Labels;
  cores: string[];
  support: string[];
  required?: string;
};

// Each signature requires its payoff package as well as supporting cards.
// Broad traits such as Human, Avengers and Machine cannot classify a deck by themselves.
const signatures: readonly Signature[] = [
  { id: "iron-man-armor", name: { zh: "钢铁侠装甲", en: "Iron Man Armor", th: "เกราะไอรอนแมน" },
    cores: ["SD01-001", "SD01-002", "SD01-009", "SD01-016", "BP01-030"],
    support: ["SD01-003", "SD01-004", "SD01-007", "BP01-023", "BP01-001"] },
  { id: "thor-power-drain", name: { zh: "雷神减战力", en: "Thor Power Drain", th: "ธอร์ลดพลัง" },
    required: "BP02-001", cores: ["BP02-001", "BP01-003", "BP02-002"],
    support: ["SD01-003", "SD01-007", "SD01-014", "BP01-009", "BP01-021"] },
  { id: "ultron-machine", name: { zh: "奥创机骸", en: "Ultron Machine", th: "อัลตรอนจักรกล" },
    cores: ["SD02-001", "SD02-002", "SD02-010", "BP01-031", "BP02-013", "BP02-017"],
    support: ["SD02-005", "SD02-006", "SD02-008", "SD02-009", "SD02-015", "BP01-034", "BP01-043", "BP01-057", "BP02-007"] },
  { id: "web-attachments", name: { zh: "蛛网结附", en: "Web Attachments", th: "ใยแมงมุมแนบการ์ด" },
    cores: ["SP01-021", "SP01-022", "SP01-032", "SP01-033", "SP01-064"],
    support: ["SP01-007", "SP01-014", "SP01-015", "SP01-025", "SP01-026", "SP01-029", "SP01-034", "SP01-069", "BP02-014", "BP02-021"] },
  { id: "web-void", name: { zh: "蛛网虚空", en: "Web Void", th: "ใยแมงมุมแดนสูญ" },
    cores: ["SP01-027", "SP01-031", "SP01-070", "SP01-077"],
    support: ["SP01-014", "SP01-015", "SP01-021", "SP01-025", "SP01-030", "SP01-032", "SP01-065", "SP01-078", "BP02-014"] },
  { id: "knull-symbiotes", name: { zh: "纳尔共生体", en: "Knull Symbiotes", th: "นัลล์ซิมไบโอต" },
    cores: ["SP01-047"],
    support: ["SP01-001", "SP01-006", "SP01-023", "SP01-050", "SP01-051", "SP01-052", "SP01-053", "SP01-054", "SP01-071"] },
  { id: "avengers-response", name: { zh: "美队应对", en: "Captain America Counter", th: "กัปตันอเมริกาโต้ตอบ" },
    cores: ["SD03-001", "SD03-003", "SD03-014", "SD03-015"],
    support: ["SD03-002", "SD03-005", "SD03-008", "SD03-009", "SD03-010", "SD03-016"] },
  { id: "quantum-maneuvers", name: { zh: "蚁人量子调度", en: "Ant-Man Quantum Maneuvers", th: "แอนท์แมนเคลื่อนพลควอนตัม" },
    cores: ["SD04-003", "SD04-005", "SD04-015"],
    support: ["SD04-006", "SD04-007", "SD04-008", "SD04-009", "SD04-011", "SD04-013", "SD04-017"] },
  { id: "fantastic-four", name: { zh: "神奇四侠 Lv4 调度", en: "Fantastic Four Lv4 Rotation", th: "แฟนแทสติกโฟร์สลับ Lv4" },
    cores: ["BP02-024", "BP02-027", "BP02-029", "BP01-075"],
    support: ["BP02-022", "BP02-030", "BP01-069", "BP01-072", "BP01-073", "BP01-074", "BP02-064"] },
  { id: "hela-revival", name: { zh: "海拉英灵复苏", en: "Hela Revival", th: "เฮล่าคืนชีพ" },
    cores: ["SD05-017", "SD05-018", "BP02-080"],
    support: ["SD05-004", "SD05-005", "SD05-006", "SD05-013", "SD05-016", "BP02-045", "BP02-050", "BP02-063"] },
  { id: "guardians-rescue", name: { zh: "银河护卫队救援", en: "Guardians Rescue", th: "การ์เดียนส์กู้ภัย" },
    cores: ["PB02-001", "PB02-003", "PB02-007", "PB02-008"],
    support: ["PB02-004", "PB02-005", "PB02-006", "PB02-009", "PB02-010", "PB01-004", "PB01-005"] },
  { id: "doom-doombots", name: { zh: "毁灭博士机器人", en: "Doctor Doom Doombots", th: "ด็อกเตอร์ดูมและดูมบอต" },
    cores: ["BP02-071", "BP02-076", "BP02-077", "BP02-081", "BP02-090"],
    support: ["BP02-082", "BP02-083", "SD01-002", "SD01-009", "SD01-016", "BP01-030"] },
  { id: "thanos-black-order", name: { zh: "灭霸黑暗教团", en: "Thanos Black Order", th: "ธานอสแบล็กออร์เดอร์" },
    cores: ["SD06-001", "BP02-074", "SD06-002", "SD06-005", "SD06-013"],
    support: ["SD06-003", "SD06-004", "SD06-006", "SD06-007", "SD06-008", "SD06-009", "SD06-010", "SD06-011", "SD06-014", "SD06-017"] },
];

export const rankedArchetypesV2 = signatures.map(signature => ({
  ...signature,
  cores: [...new Set(signature.cores.map(effectNumberV2))],
  support: [...new Set(signature.support.map(effectNumberV2))],
  required: signature.required ? effectNumberV2(signature.required) : undefined,
}));

const hybrid = { id: "hybrid", name: { zh: "混合体系", en: "Hybrid", th: "ผสมหลายสาย" } };
const other = { id: "unclassified", name: { zh: "未识别体系", en: "Unclassified", th: "ไม่ทราบสายเด็ค" } };
const labels = new Map([...rankedArchetypesV2, hybrid, other].map(({ id, name }) => [id, name]));
export const rankedArchetypeLabelV2 = (id: string) => labels.get(id);
type Print = { number: string; color: number };
export type RankedPrintMap = ReadonlyMap<string, Print>;

export function rankedPrintsV2(catalog: CardDatabase) {
  return new Map(catalog.cards.filter(card => card.card_type === 1 && Object.hasOwn(catalog.attributes, card.attribute))
    .map(card => [card.id, { number: effectNumberV2(card.card_no), color: card.attribute }] as const));
}

export function classifyRankedDeckV2(
  deck: readonly string[] | undefined, prints: RankedPrintMap,
): RankedDeckClassificationV2 | null {
  if (deck?.length !== 50) return null;
  const counts = new Map<string, number>();
  const colors = new Set<number>();
  for (const id of deck) {
    const card = prints.get(id);
    if (!card) return null;
    counts.set(card.number, (counts.get(card.number) ?? 0) + 1);
    colors.add(card.color);
  }
  if (colors.size > 2) return null;
  const candidates = rankedArchetypesV2.flatMap(signature => {
    if (signature.required && !counts.has(signature.required)) return [];
    const cores = signature.cores.filter(id => counts.has(id));
    const support = signature.support.filter(id => counts.has(id));
    const copies = (ids: string[]) => ids.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0);
    const coreCount = copies(cores);
    const supportCount = copies(support);
    const singlePayoff = signature.cores.length === 1;
    // Avoid classifying a deck from a few generic cards or a one-copy tech choice.
    if (cores.length < (singlePayoff ? 1 : 2) || coreCount < (singlePayoff ? 2 : 4)
      || support.length < 3 || coreCount + supportCount < (singlePayoff ? 13 : 11)) return [];
    return [{ signature, score: coreCount * 2 + supportCount }];
  }).sort((a, b) => b.score - a.score);
  const [first, second] = candidates;
  const { id } = !first ? other : second && first.score - second.score < 4 ? hybrid : first.signature;
  return { version: RANKED_ARCHETYPE_VERSION_V2, id, colors: [...colors].sort((a, b) => a - b) };
}
