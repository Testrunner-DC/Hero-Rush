import type { Translate } from "../i18n/locale";
import type { Puzzle } from "./puzzles";

type Lesson = { label: string; goal: string; rule: string };
export function lessonText(t: Translate): Record<Puzzle["id"], Lesson> {
  return {
    opening: {
      label: t("Opening hand", "起手调度", "เปลี่ยนมือเริ่มต้น"),
      goal: t("Select at least one of your six cards and confirm the redraw.", "选中至少一张起手牌，确认调度。", "เลือกการ์ดเริ่มต้นอย่างน้อยหนึ่งใบแล้วยืนยันเปลี่ยนมือ"),
      rule: t("Draw six. The first player chooses what to replace first. Put those cards on the bottom, draw the same number, then shuffle. You may keep all six in a normal game.",
        "双方各抽 6 张，先攻方先调度。把想换的牌放回卡组底，抽回等量的牌，再洗牌。实际对局也可以全部保留。",
        "จั่วคนละ 6 ใบ ผู้เล่นก่อนเลือกเปลี่ยนก่อน วางใบที่เปลี่ยนไว้ใต้เด็ค จั่วเท่าจำนวนที่เปลี่ยนแล้วสับเด็ค ในเกมจริงเก็บทั้ง 6 ใบได้"),
    },
    deploy: {
      label: t("Deploy to base", "基地部署", "วางในฐาน"),
      goal: t("Set a hand card face down in your base and draw one.", "从手牌盖放一张到基地，抽一张牌。", "วางการ์ดจากมือคว่ำในฐานแล้วจั่วหนึ่งใบ"),
      rule: t("Once in your action phase, set one card and draw one. Your base holds six. A covered card pays as Lv1 for a high-level call. It cannot move into battle while covered.",
        "每回合行动阶段最多部署 1 次，基地上限 6 张。盖卡可以按 Lv1 支付高等级号召。盖卡不是角色，不能直接移进战区。",
        "วางได้หนึ่งครั้งในช่วงแอ็กชัน ฐานจุ 6 ใบ การ์ดคว่ำใช้จ่ายค่าเรียกระดับสูงได้เท่ากับ Lv1 แต่ไม่ใช่ตัวละครและย้ายเข้าสนามรบไม่ได้"),
    },
    call: {
      label: t("Call a character", "号召角色", "เรียกตัวละคร"),
      goal: t("Call the character in your hand to the vanguard.", "将手牌中的角色号召到先锋区。", "เรียกตัวละครจากมือไปแนวหน้า"),
      rule: t("Call Lv3 or lower directly. For Lv4 or above, retreat cards with exactly the required total level. Normally you have three action calls. The first player has just one on turn one.",
        "Lv3 及以下可直接号召。Lv4 及以上须撤退等级合计恰好相等的材料。通常每回合最多行动号召 3 次，先攻首回合仅 1 次。",
        "เรียก Lv3 หรือต่ำกว่าได้โดยตรง ตั้งแต่ Lv4 ต้องถอยการ์ดให้ผลรวมระดับเท่ากับค่าที่ต้องจ่าย ปกติเรียกในช่วงแอ็กชันได้ 3 ครั้ง ผู้เล่นก่อนเรียกได้ครั้งเดียวในเทิร์นแรก"),
    },
    move: {
      label: t("Base movement", "战基移动", "ย้ายระหว่างฐานกับสนาม"),
      goal: t("Move the face-up character from your base into battle.", "将基地中的正面角色移入战区。", "ย้ายตัวละครหงายจากฐานเข้าสนามรบ"),
      rule: t("A character usually moves between base and battle once in your action phase. A character placed this turn cannot use that move. A card effect can grant a separate move.",
        "每个角色通常在自己的行动阶段有 1 次战基移动机会。本回合新放置的角色不能使用这次机会。卡效给予的移动独立计算。",
        "ตัวละครปกติย้ายระหว่างฐานกับสนามได้หนึ่งครั้งในช่วงแอ็กชัน ตัวที่เพิ่งวางเทิร์นนี้ใช้สิทธิ์นี้ไม่ได้ การย้ายจากเอฟเฟกต์นับแยก"),
    },
    attach: {
      label: t("Attachments", "结附与卡效", "การ์ดแนบ"),
      goal: t("Activate the card in hand and attach it to the Human in front.", "起动手牌效果，结附给先锋区的人类角色。", "ใช้เอฟเฟกต์จากมือแล้วแนบกับมนุษย์แนวหน้า"),
      rule: t("Check the active zone first. Activate an effect yourself, follow a trigger when its condition occurs, or apply a continuous effect while it is active. Attachments follow their host without using another slot.",
        "先看生效区域。起动由玩家操作，触发要等时点，常驻在满足条件时持续生效。结附卡跟随宿主，不额外占格。",
        "ดูเขตที่เอฟเฟกต์ทำงานก่อน เอฟเฟกต์สั่งใช้ต้องกดเอง ทริกเกอร์รอจังหวะ ส่วนเอฟเฟกต์ต่อเนื่องมีผลเมื่อครบเงื่อนไข การ์ดแนบตามตัวละครโดยไม่กินช่องเพิ่ม"),
    },
    layout: {
      label: t("Formation", "调整阵型", "จัดตำแหน่ง"),
      goal: t("Shift your flank character to the vanguard and confirm.", "将侧翼角色调整至先锋区，确认阵型。", "จัดตัวละครปีกไปแนวหน้าแล้วยืนยัน"),
      rule: t("The first player skips battle on turn one. At the start of battle you may rearrange your four positions once. This does not count as movement. Attack from the vanguard, then the flanks in either order, then the rear.",
        "先攻首回合跳过战斗。进入战斗阶段可以调整一次阵型，调整不算移动。按先锋、侧翼、后卫的顺序攻击，两侧翼的先后由你决定。",
        "ผู้เล่นก่อนข้ามการต่อสู้เทิร์นแรก จัดตำแหน่งได้ครั้งเดียวก่อนสู้โดยไม่นับเป็นการย้าย โจมตีจากแนวหน้า ปีกทั้งสองตามลำดับที่เลือก แล้วจึงแนวหลัง"),
    },
    response: {
      label: t("Counter window", "战斗应对", "การตอบโต้"),
      goal: t("Confirm formation, attack the gap and pass as defender. Then activate the base card and attach it to the attacker.", "确认阵型，攻击破绽。防守方跳过后，起动基地卡的应对效果，结附给攻击角色。", "ยืนยันตำแหน่ง โจมตีช่องโหว่ ให้ฝ่ายรับผ่าน แล้วใช้การ์ดฐานตอบโต้โดยแนบกับผู้โจมตี"),
      rule: t("Choose a target within R. The defender responds first. Alternate until both pass in succession. A counter call requires the Counter ability. In combat the lower Power retreats. Equal Power normally retreats both.",
        "在射程 R 内选目标，防守方先应对。双方轮流操作，连续跳过才结束应对。应对号召需要「应对」能力。角色交战时战力低的一方撤退，同战力通常双方撤退。",
        "เลือกเป้าหมายในระยะ R ฝ่ายรับตอบก่อน ผลัดกันจนผ่านติดกันทั้งสองฝ่าย การเรียกตอบโต้ต้องมีความสามารถตอบโต้ เมื่อสู้กันฝ่ายพลังต่ำกว่าถอย ถ้าเท่ากันปกติถอยทั้งคู่"),
    },
    breach: {
      label: t("Win on a breach", "破绽决胜", "โจมตีช่องโหว่เพื่อชนะ"),
      goal: t("Confirm formation and attack an empty position. Pass for both sides to score the ninth point.", "确认阵型，攻击空位。双方跳过应对，拿下第九分。", "ยืนยันตำแหน่ง โจมตีช่องว่าง แล้วผ่านทั้งสองฝ่ายเพื่อเก็บแต้มที่เก้า"),
      rule: t("An empty battle position is a breach. A successful hit usually adds one Rush card to your timeline. You win at nine, when your rival’s main deck runs out, or when an effect grants victory.",
        "空置的战区就是破绽。攻破通常把 1 张冲击卡放入时间线。时间线达到 9 张、对方主卡组耗尽，或卡效宣告胜利，都能获胜。",
        "ช่องสนามรบที่ว่างคือช่องโหว่ โจมตีสำเร็จโดยปกติจะเพิ่มการ์ดรัชหนึ่งใบในไทม์ไลน์ ชนะเมื่อมีครบ 9 ใบ เมื่อเด็คหลักคู่แข่งหมด หรือเมื่อเอฟเฟกต์ให้ชนะ"),
    },
  };
}
