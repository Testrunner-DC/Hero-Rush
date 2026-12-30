import type { VisibleCardV2, CommandErrorCodeV2, GameEventV2, PendingDecisionV2 } from "@hero-rush/game-core";
import type { Translate } from "./locale";

// Display labels only. Never substitute these strings into decisions or commands.
type Copy = readonly [string, string, string];
const moveRestrictions: Record<NonNullable<VisibleCardV2["moveRestriction"]>, [Copy, Copy]> = {
  CARD_MOVE_FORBIDDEN: [
    ["Locked", "禁移", "ห้ามย้าย"], ["An effect prevents movement this turn.", "受效果限制，本回合不能移动。", "เอฟเฟกต์ห้ามย้ายในเทิร์นนี้"],
  ],
  BASE_FULL: [
    ["Base full", "基地满", "ฐานเต็ม"], ["No free space in the base.", "基地已满，没有可用落点。", "ไม่มีที่ว่างในฐาน"],
  ],
  BATTLE_FULL: [
    ["No slot", "战区满", "สนามเต็ม"], ["No battle position is empty.", "战区已满，没有可用落点。", "ไม่มีตำแหน่งว่างในสนามรบ"],
  ],
};
export function moveRestrictionText(card: VisibleCardV2, t: Translate, short = false) {
  const copy = card.moveRestriction && moveRestrictions[card.moveRestriction];
  return copy ? t(...copy[short ? 0 : 1]) : undefined;
}

const updateFailed: Copy = ["The board couldn’t update. Refresh to try again.", "场面更新失败，请刷新页面重试。", "อัปเดตสนามไม่ได้ โปรดรีเฟรชหน้าแล้วลองอีกครั้ง"];
const labels: Readonly<Record<string, Copy> & Record<GameEventV2["type"], Copy>> = {
  "手牌": ["Hand", "手牌", "มือ"],
  "基地区": ["Base", "基地区", "ฐาน"],
  "战区": ["Battlefield", "战区", "สนามรบ"],
  "时间线": ["Timeline", "时间线", "ไทม์ไลน์"],
  "撤退区": ["Retreat", "撤退区", "กองถอยทัพ"],
  "虚空区": ["Void", "虚空区", "วอยด์"],
  "结附区": ["Attached", "结附区", "การ์ดแนบ"],
  "卡组顶": ["Deck top", "卡组顶", "บนเด็ค"],
  "卡组顶排序": ["Deck order", "卡组顶排序", "เรียงเด็ค"],
  "常驻效果顺序": ["Continuous effect order", "常驻效果顺序", "ลำดับเอฟเฟกต์ต่อเนื่อง"],
  "同时触发效果顺序": ["Trigger order", "同时触发效果顺序", "ลำดับเอฟเฟกต์"],
  "高等级号召支付": ["High-level call cost", "高等级号召支付", "ค่าร่ายระดับสูง"],
  "结束阶段弃牌": ["End phase discard", "结束阶段弃牌", "ทิ้งการ์ดเมื่อจบเทิร์น"],
  "可选触发效果": ["Optional trigger", "可选触发效果", "เอฟเฟกต์เลือกใช้"],
  "指定区域": ["Marked zones", "指定区域", "โซนที่ระบุ"],
  "选择敌方基地 1 张盖卡撤退": ["Choose 1 face-down card in your opponent’s Base to retreat.", "选择对方基地 1 张盖卡撤退。", "เลือกการ์ดคว่ำในฐานฝ่ายตรงข้าม 1 ใบให้ถอยทัพ"],
  "选择我方 1 张手牌舍弃，并选择敌方基地 2 张盖卡撤退": [
    "Choose 1 card from your hand to discard and 2 face-down cards in your opponent’s Base to retreat.",
    "选择 1 张手牌舍弃，并选择对方基地 2 张盖卡撤退。",
    "เลือกการ์ดบนมือ 1 ใบเพื่อทิ้ง และเลือกการ์ดคว่ำในฐานฝ่ายตรงข้าม 2 ใบให้ถอยทัพ",
  ],
  "选择己方空战区或基地明置此卡": ["Place face up in an empty Battle zone or in your Base.", "选择己方空战区或基地明置此卡", "วางการ์ดหงายในเขตต่อสู้ที่ว่างหรือฐานของคุณ"],
  "选择己方空战区或基地明置角色": ["Place the character face up in an empty Battle zone or in your Base.", "选择己方空战区或基地明置角色", "วางตัวละครหงายในเขตต่อสู้ที่ว่างหรือฐานของคุณ"],
  "选择基地 6 张卡撤退，再选择己方空战区或腾出的基地明置此卡": [
    "Select 6 cards in your Base to retreat, then choose an empty Battle zone or a free Base slot.",
    "选择基地 6 张卡撤退，再选择空战区或腾出的基地。",
    "เลือกการ์ดในฐาน 6 ใบให้ถอยทัพ แล้วเลือกช่องว่างในเขตต่อสู้หรือฐาน",
  ],
  "选择我方战区 1 张人类角色撤退，并选择莫比亚斯的放置战区": [
    "Retreat 1 Human from your Battle zone. Place this card in that zone or an empty one.",
    "选择我方战区 1 张人类角色撤退，再选择腾出或空闲的战区放置此卡。",
    "เลือกตัวละครมนุษย์ 1 ใบในเขตต่อสู้ของคุณให้ถอยทัพ แล้ววางการ์ดนี้ในเขตเดิมหรือเขตที่ว่าง",
  ],
  "选择我方战区 1 张 Lv6 角色撤退，并选择此卡的场上落点": [
    "Retreat a Lv6 character in Battle. Choose a free position, including its slot or your Base.",
    "撤退我方战区 1 张 Lv6 角色，再选空战区、刚腾出的战区或基地。",
    "ถอยตัวละคร Lv6 จากสนามรบ 1 ใบ แล้วเลือกช่องว่าง ช่องที่เพิ่งว่าง หรือฐาน",
  ],
  "舍弃 1 张手牌，随机撤退敌方基地 2 张盖卡": [
    "Discard 1 card. Retreat 2 random set cards from the opposing Base.",
    "舍弃 1 张手牌，随机撤退敌方基地 2 张盖卡。",
    "ทิ้งการ์ดบนมือ 1 ใบ แล้วสุ่มให้การ์ดคว่ำ 2 ใบในฐานฝ่ายตรงข้ามถอยทัพ",
  ],
  "选择对方基地 1 张 Lv3 或以下角色撤退": [
    "Retreat a Lv3 or lower character in the opposing Base.", "选择对方基地 1 张 Lv3 或以下角色撤退。",
    "เลือกตัวละคร Lv3 หรือต่ำกว่าในฐานฝ่ายตรงข้าม 1 ใบให้ถอยทัพ",
  ],
  "裁剪战区浩克，选择落点及可用的同等级敌方角色": [
    "Prune a Hulk in Battle. Choose a slot and, if available, an enemy of the same level.",
    "裁剪战区 1 张浩克并选择落点。若有同等级敌方战区角色，须选 1 张。",
    "นำฮัลค์ในสนามรบออก เลือกช่องวางและตัวละครศัตรูเลเวลเดียวกัน 1 ใบถ้ามี",
  ],
  "选择撤退区 1 张 Lv4 或以上角色裁剪，再选择己方空战区或基地明置此卡": [
    "Prune a Lv4+ character from Retreat, then choose an empty Battle zone or your Base.",
    "选择撤退区 1 张 Lv4 或以上角色裁剪，再选择空战区或基地。",
    "เลือกตัวละคร Lv4 ขึ้นไปจากกองถอยทัพเพื่อตัดออก แล้วเลือกเขตต่อสู้ที่ว่างหรือฐานของคุณ",
  ],
  "选择 1 张己方场上 Lv3【复仇者联盟】角色撤退；也可同时选择 1 张合法手牌及放置战区": [
    "Retreat a Lv3 Avenger from your field. To place another, also choose a card in hand and a Battle zone.",
    "选择己方场上 1 张 Lv3【复仇者联盟】角色撤退。若要放置新角色，再选择手牌和战区。",
    "เลือกตัวละคร Avengers Lv3 ในสนามของคุณให้ถอยทัพ หากต้องการวางตัวใหม่ ให้เลือกการ์ดบนมือและเขตต่อสู้ด้วย",
  ],
  "选择 1 张己方场上 Lv3【复仇者联盟】角色撤退": [
    "Retreat a Lv3 Avenger from your field.", "选择己方场上 1 张 Lv3【复仇者联盟】角色撤退。", "เลือกตัวละคร Avengers Lv3 ในสนามของคุณให้ถอยทัพ",
  ],
  "选择撤退区 1 张 Lv2 或以下黄色角色及其放置战区": [
    "Choose 1 yellow character of Lv2 or lower from your Retreat and an empty Battle zone for it.",
    "选择撤退区 1 张 Lv2 或以下黄色角色及其放置战区",
    "เลือกตัวละครสีเหลือง Lv2 หรือต่ำกว่า 1 ใบจากกองถอยทัพของคุณ แล้วเลือกเขตต่อสู้ที่ว่างเพื่อวางตัวละครนั้น",
  ],
  "选择手牌 Lv4 或以下【钢铁侠】和我方先锋角色互相替换": [
    "Swap your Vanguard with a Lv4 or lower Iron Man from your hand.",
    "选择手牌 Lv4 或以下【钢铁侠】和我方先锋角色互相替换",
    "สลับตัวละครแนวหน้าของคุณกับไอรอนแมน Lv4 หรือต่ำกว่า 1 ใบจากมือของคุณ",
  ],
  "选择双方战区各 1 张 Lv 相同的角色移回各自卡组顶": [
    "Choose 2 characters of the same Lv, 1 from each side’s Battle zone. Return them to the tops of their owners’ decks.",
    "选择双方战区各 1 张 Lv 相同的角色移回各自卡组顶",
    "เลือกตัวละคร Lv เท่ากันจากสนามรบฝ่ายละ 1 ใบ แล้วนำทั้งสองใบกลับไปบนสุดของเด็คเจ้าของแต่ละใบ",
  ],
  "选择我方撤退区 1 张角色移回卡组底": [
    "Choose 1 character from your Retreat to return to the bottom of your deck.",
    "选择我方撤退区 1 张角色移回卡组底",
    "เลือกตัวละคร 1 ใบจากกองถอยทัพของคุณกลับไปไว้ใต้เด็คของคุณ",
  ],
  "选择你自己的 1 张手牌盖放进基地": [
    "Choose 1 card from your hand to place face down in your Base.",
    "选择你自己的 1 张手牌盖放进基地",
    "เลือกการ์ดจากมือของคุณ 1 ใบเพื่อวางคว่ำในฐานของคุณ",
  ],
  "展示 1 张红色手牌": ["Reveal 1 red card from your hand.", "展示 1 张红色手牌", "แสดงการ์ดสีแดงจากมือของคุณ 1 ใบ"],
  "展示 1 张红色手牌，若与此卡 Lv 相同，同时选择其放置战区": [
    "Reveal 1 red card from your hand. If its Lv matches this card’s Lv, also choose an empty Battle zone for it.",
    "展示 1 张红色手牌，若与此卡 Lv 相同，同时选择其放置战区",
    "แสดงการ์ดสีแดงจากมือของคุณ 1 ใบ หาก Lv เท่ากับการ์ดนี้ ให้เลือกเขตต่อสู้ที่ว่างเพื่อวางการ์ดนั้นด้วย",
  ],
  "裁剪此卡，选择虚空区 1 张 Lv3【蜘蛛侠】及放置位置（战区或基地）": [
    "Prune this card. Choose 1 Lv3 Spider-Man from your Void and place it in an empty Battle zone or your Base.",
    "裁剪此卡，选择虚空区 1 张 Lv3【蜘蛛侠】及放置位置（战区或基地）",
    "ตัดการ์ดนี้ออก เลือกตัวละคร Lv3 ที่มีคำว่าสไปเดอร์แมนในชื่อ 1 ใบจากวอยด์ของคุณ แล้วเลือกวางในเขตต่อสู้ที่ว่างหรือฐานของคุณ",
  ],
  "选择撤退区另一张【奥创】及其放置战区，如此做后盖放全部手牌": [
    "Choose another Ultron from your Retreat and an empty Battle zone for it. If placed, put your entire hand face down in your Base.",
    "选择撤退区另一张【奥创】及其放置战区，如此做后盖放全部手牌",
    "เลือกอัลตรอนอีก 1 ใบจากกองถอยทัพของคุณและเขตต่อสู้ที่ว่าง หากวางได้ ให้วางการ์ดทั้งหมดจากมือคว่ำในฐานของคุณ",
  ],
  "选择敌方战区 1 张角色降低战力": [
    "Choose 1 enemy character in a Battle zone to lose Power.",
    "选择敌方战区 1 张角色降低战力",
    "เลือกตัวละครศัตรูในสนามรบ 1 ใบเพื่อลดพลัง",
  ],
  "仅舍弃卡组顶 2 张卡": ["Discard only the top 2 cards of your deck.", "仅舍弃卡组顶 2 张卡", "ทิ้งเฉพาะการ์ดบนสุดของเด็คคุณ 2 ใบ"],
  "选择己方 Lv 最高角色和敌方 Lv 最低角色各 1 张移回手牌": [
    "Choose 1 of your highest-Lv characters and 1 of the opponent’s lowest-Lv characters in the Battle zones. Return both to their owners’ hands.",
    "选择己方 Lv 最高角色和敌方 Lv 最低角色各 1 张移回手牌",
    "เลือกตัวละคร Lv สูงสุดในสนามรบของคุณ 1 ใบและตัวละคร Lv ต่ำสุดในสนามรบฝ่ายตรงข้าม 1 ใบ แล้วนำทั้งสองใบกลับขึ้นมือเจ้าของ",
  ],
  "场面": ["Board", "场面", "สนาม"],
  "先锋区": ["Vanguard", "先锋区", "แนวหน้า"],
  "后卫区": ["Rear", "后卫区", "แนวหลัง"],
  "侧翼区": ["Flank", "侧翼区", "ปีก"],
  "冲击卡组": ["Rush deck", "冲击卡组", "เด็ครัช"],
  "主卡组": ["Main deck", "主卡组", "เด็คหลัก"],
  "应对": ["Counter", "应对", "โต้กลับ"],
  "拦截": ["BLOCK", "拦截", "สกัด"],
  "连击": ["DOUBLE ATTACK", "连击", "โจมตีสองครั้ง"],
  "强袭": ["Assault", "强袭", "จู่โจม"],
  "速攻": ["Quick Attack", "速攻", "โจมตีเร็ว"],
  "猛袭": ["Onslaught", "猛袭", "บุกหนัก"],
  "空袭": ["AIR STRIKE", "空袭", "โจมตีทางอากาศ"],
  "唯一": ["Unique", "唯一", "พิเศษ"],
  "应对·起动": ["Counter", "应对·起动", "โต้กลับ"],
  "起动效果": ["Activate", "起动效果", "ใช้งาน"],
  "效果": ["Effect", "效果", "เอฟเฟกต์"],
  "应对起动": ["Counter", "应对起动", "โต้กลับ"],
  "触发效果": ["Triggered effect", "触发效果", "เอฟเฟกต์ทริกเกอร์"],
  "行动": ["Action", "行动", "แอ็กชัน"],
  "调整": ["Move", "调整", "จัดทัพ"],
  "战斗": ["Battle", "战斗", "ต่อสู้"],
  "抽卡": ["Draw", "抽卡", "จั่ว"],
  "回合开始": ["Start", "回合开始", "เริ่ม"],
  "回合结束": ["End", "回合结束", "จบ"],
  "起始调度": ["Mulligan", "起始调度", "เปลี่ยนมือ"],
  "行动阶段": ["Action", "行动阶段", "แอ็กชัน"],
  "战斗阶段": ["Battle", "战斗阶段", "ต่อสู้"],
  "战区调整": ["Reposition", "战区调整", "จัดทัพ"],
  "选择侧翼": ["Choose flank", "选择侧翼", "เลือกปีก"],
  "攻击机会": ["Attack", "攻击机会", "โจมตี"],
  "选择目标": ["Target", "选择目标", "เป้าหมาย"],
  "战斗应对": ["Battle counter", "战斗应对", "โต้กลับการโจมตี"],
  "回合应对": ["Turn counter", "回合应对", "โต้กลับท้ายเทิร์น"],
  "对局结束": ["Game over", "对局结束", "จบเกม"],
  "上方玩家": ["Top player", "上方玩家", "ผู้เล่นด้านบน"],
  "下方玩家": ["Bottom player", "下方玩家", "ผู้เล่นด้านล่าง"],
  "对局记录": ["Match log", "对局记录", "บันทึกเกม"],
  "对局进程与操作": ["Turn and actions", "对局进程与操作", "เทิร์นและการเล่น"],
  "public": ["Spectator", "公开", "ผู้ชม"],
  "player": ["Player", "玩家", "ผู้เล่น"],
  "admin": ["Administrator", "管理员", "ผู้ดูแล"],
  "referee": ["Referee", "裁判", "กรรมการ"],
  "vanguard": ["Vanguard", "先锋区", "แนวหน้า"],
  "base": ["Base", "基地区", "ฐาน"],
  "hand": ["Hand", "手牌", "มือ"],
  "top": ["Deck top", "主卡组顶", "บนเด็ค"],
  "bottom": ["Deck bottom", "主卡组底", "ล่างเด็ค"],
  "baseCards": ["Base · Face up", "基地正面", "ฐานหงาย"],
  "baseCovered": ["Base · Face down", "基地盖放", "ฐานคว่ำ"],
  "void": ["Void", "虚空区", "วอยด์"],
  "attached": ["Attachment", "结附卡", "การ์ดติดตั้ง"],
  "timeline": ["Timeline", "时间线", "ไทม์ไลน์"],
  "field": ["Battlefield", "战区", "สนาม"],
  "deck": ["Main deck", "主卡组", "เด็คหลัก"],
  "retreat": ["Retreat", "撤退区", "กองถอยทัพ"],
  "range": ["Range", "距离", "ระยะ"],
  "level": ["Level", "等级", "ระดับ"],
  "power": ["Power", "战力", "พลัง"],
  "setup": ["Setup", "准备中", "เตรียมเกม"],
  "connecting": ["Connecting", "连接中", "กำลังเชื่อมต่อ"],
  "reconnecting": ["Reconnecting", "正在重连", "กำลังเชื่อมต่ออีกครั้ง"],
  "connected": ["Connected", "在线", "เชื่อมต่อแล้ว"],
  "creating": ["Creating", "创建中", "กำลังสร้าง"],
  "ready": ["Ready", "就绪", "พร้อม"],
  "error": ["Error", "连接错误", "เกิดข้อผิดพลาด"],
  "服务端建立沙盒": ["Practice started", "服务端建立沙盒", "เริ่มเกมทดลองแล้ว"],
  "服务端接受命令": ["Move accepted", "服务端接受命令", "รับคำสั่งแล้ว"],
  "双方跳过调度": ["Both players kept their hands", "双方跳过调度", "ทั้งสองฝ่ายเก็บมือเดิม"],
  "SD01 现实 预组": ["SD01 Reality", "SD01 现实", "SD01 ความจริง"],
  "SD02 心灵 预组": ["SD02 Mind", "SD02 心灵", "SD02 จิตใจ"],
  "SD03 空间 预组": ["SD03 Space", "SD03 空间", "SD03 มิติ"],
  "SD05 灵魂": ["SD05 Soul · Practice", "SD05 灵魂 · 练习构筑", "SD05 วิญญาณ · ฝึกซ้อม"],
  "SD06 力量": ["SD06 Power · Practice", "SD06 力量 · 练习构筑", "SD06 พลัง · ฝึกซ้อม"],
  "SD04 时间 预组": ["SD04 Time", "SD04 时间", "SD04 เวลา"],
  "选择此卡 1 张【蛛网】结附卡与此卡互相替换": ["Choose 1 Web attachment to swap with this card.", "选择此卡 1 张【蛛网】结附卡与此卡互相替换", "เลือกการ์ดแนบใยแมงมุม 1 ใบเพื่อสลับกับใบนี้"],
  "选择敌方战区 1 张角色，本回合战力 -1000": ["Choose 1 enemy character in a BATTLE ZONE. It loses 1000 Power this turn.", "选择敌方战区 1 张角色，本回合战力 -1000", "เลือกตัวละครศัตรูในสนามรบ 1 ใบ ลดพลัง 1000 ในเทิร์นนี้"],
  "选择抽牌后的 1 张手牌舍弃": ["Discard 1 card from your hand after drawing.", "选择抽牌后的 1 张手牌舍弃", "หลังจั่ว เลือกทิ้งการ์ดบนมือ 1 ใบ"],
  "基地区已满": ["Your base is full.", "基地区已满", "ฐานของคุณเต็มแล้ว"],
  "目标战区已有角色": ["That battle zone is occupied.", "目标战区已有角色", "มีตัวละครในช่องนั้นแล้ว"],
  "己方场上已经存在同名【唯一】卡牌": ["A UNIQUE card with this name is already in play.", "己方场上已经存在同名【唯一】卡牌", "มีการ์ด UNIQUE ชื่อเดียวกันในสนามแล้ว"],
  "本回合行动号召次数已用完": ["You have used all calls for this turn.", "本回合行动号召次数已用完", "ใช้สิทธิ์เรียกครบแล้วในเทิร์นนี้"],
  "本回合已经进行过基地部署": ["You already deployed this turn.", "本回合已经进行过基地部署", "วางฐานแล้วในเทิร์นนี้"],
  "无法加载对局记录": ["Could not load history", "无法加载对局记录", "โหลดประวัติไม่สำเร็จ"],
  "无法加载录像": ["Could not load replay", "无法加载录像", "โหลดรีเพลย์ไม่สำเร็จ"],
  "服务器返回了无效 JSON": updateFailed,
  "服务器返回了无法解析的 V2 沙盒消息": updateFailed,
  "无法连接 V2 权威沙盒服务": ["Couldn’t start practice. Check your connection and try again.", "无法开始练习，请检查网络后重试。", "เริ่มเกมฝึกไม่ได้ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"],
  "沙盒尚未由服务器建立": ["Wait until practice starts.", "请等待练习开始。", "โปรดรอจนเกมฝึกเริ่ม"],
  "沙盒连接不可用，命令未发送": ["Move not sent. Try again after reconnecting.", "操作未生效，恢复连接后请重试。", "เล่นไม่สำเร็จ โปรดลองอีกครั้งเมื่อเชื่อมต่อแล้ว"],
  "服务器返回了无法解析的 V2 消息": updateFailed,
  "服务器返回的 V2 对局视图无效": updateFailed,
  "rear": ["Rear", "后卫区", "แนวหลัง"],
  "flankLeft": ["Left flank", "左侧翼区", "ปีกซ้าย"],
  "flankRight": ["Right flank", "右侧翼区", "ปีกขวา"],
  "finished": ["Finished", "已结束", "จบเกม"],
  "active": ["In play", "对局中", "กำลังเล่น"],
  "playing": ["In play", "对局中", "กำลังเล่น"],
  "mulligan": ["Mulligan", "起始调度", "เปลี่ยนมือ"],
  "SETUP_ORDER": ["Turn order", "决定先后手", "เลือกลำดับเล่น"],
  "决定先后手": ["Turn order", "决定先后手", "เลือกลำดับเล่น"],
  "ORDER_CHOSEN": ["Chose turn order", "决定先后手", "เลือกลำดับแล้ว"],
  "SETUP_MULLIGAN": ["Mulligan", "起始调度", "เปลี่ยนมือ"],
  "TURN_START": ["Turn start", "回合开始", "เริ่มเทิร์น"],
  "ACTION": ["Action", "行动阶段", "แอ็กชัน"],
  "BATTLE_START": ["Start battle", "战斗开始", "เริ่มต่อสู้"],
  "BATTLE_ADJUST": ["Reposition", "战区调整", "จัดทัพ"],
  "BATTLE_NEXT": ["Battle", "战斗阶段", "ต่อสู้"],
  "BATTLE_FLANK_CHOICE": ["Choose flank", "选择侧翼", "เลือกปีก"],
  "BATTLE_ATTACK": ["Attack", "攻击机会", "โจมตี"],
  "BATTLE_TARGET": ["Target", "选择目标", "เลือกเป้าหมาย"],
  "BATTLE_RESPONSE": ["Battle counter", "战斗应对", "โต้กลับการโจมตี"],
  "TURN_RESPONSE_START": ["Before end of turn", "回合结束前", "ก่อนจบเทิร์น"],
  "TURN_RESPONSE": ["Turn counter", "回合应对", "โต้กลับท้ายเทิร์น"],
  "END_TRIGGER": ["End effects", "结束效果", "เอฟเฟกต์ท้ายเทิร์น"],
  "END_EXPIRE": ["Effects expire", "效果到期", "เอฟเฟกต์หมดอายุ"],
  "END_DISCARD": ["Discard", "结束弃牌", "ทิ้งการ์ด"],
  "TURN_SWITCH": ["Change turn", "回合交替", "เปลี่ยนเทิร์น"],
  "FINISHED": ["Game over", "对局结束", "จบเกม"],
  "MULLIGAN_SUBMITTED": ["Mulligan submitted", "完成调度", "เปลี่ยนมือแล้ว"],
  "TURN_STARTED": ["Turn started", "回合开始", "เริ่มเทิร์น"],
  "TURN_CARDS_DRAWN": ["Drew cards", "抽卡", "จั่วการ์ด"],
  "CARDS_DISCARDED": ["Discarded", "弃牌", "ทิ้งการ์ด"],
  "CARDS_RETREATED": ["Retreated", "撤退", "ถอยทัพ"],
  "CARDS_BANISHED": ["Moved to Void", "裁剪至虚空", "ส่งไปวอยด์"],
  "CARDS_REVEALED": ["Revealed", "展示卡牌", "เปิดเผยการ์ด"],
  "CARDS_COVERED": ["Covered", "盖伏卡牌", "คว่ำการ์ด"],
  "BASE_CARD_FLIPPED": ["Revealed a base card", "翻开基地卡", "เปิดการ์ดฐาน"],
  "CARDS_PLACED_IN_BASE": ["Placed in base", "放入基地", "วางที่ฐาน"],
  "CARD_PLACED_FIELD_BY_EFFECT": ["Placed by effect", "效果放置", "วางด้วยเอฟเฟกต์"],
  "CARD_MOVED_TO_DECK_BOTTOM": ["Moved to deck bottom", "移至卡组底", "ส่งไปใต้เด็ค"],
  "CARDS_RETURNED_TO_HAND": ["Returned to hand", "返回手牌", "กลับขึ้นมือ"],
  "CARD_VALUE_CHANGED": ["Stat changed", "数值变化", "เปลี่ยนค่าพลัง"],
  "EFFECT_USE_MARKED": ["Effect use recorded", "记录使用次数", "บันทึกการใช้เอฟเฟกต์"],
  "BASE_DEPLOYED": ["Base deployed", "基地部署", "วางฐาน"],
  "SUMMON_PAYMENT_REQUESTED": ["Choose call cost", "选择号召素材", "เลือกการ์ดจ่ายค่าร่าย"],
  "SUMMON_DESTINATION_REQUESTED": ["Choose call position", "选择号召位置", "เลือกตำแหน่งเรียก"],
  "SUMMON_PAYMENT_CANCELLED": ["Call cancelled", "取消号召", "ยกเลิกการเรียก"],
  "CHARACTER_SUMMONED": ["Character called", "号召角色", "เรียกตัวละคร"],
  "CHARACTER_PLACED": ["Character placed", "放置角色", "วางตัวละคร"],
  "BATTLE_BASE_MOVED": ["Moved", "调整位置", "ย้ายตำแหน่ง"],
  "ACTION_PHASE_ENDED": ["Action phase ended", "行动结束", "จบช่วงแอ็กชัน"],
  "BATTLE_PHASE_STARTED": ["Battle phase started", "战斗开始", "เริ่มช่วงต่อสู้"],
  "BATTLE_LAYOUT_SUBMITTED": ["Formation confirmed", "确认战区", "ยืนยันรูปขบวน"],
  "FLANK_ATTACKER_CHOSEN": ["First flank chosen", "选择先攻侧翼", "เลือกปีกโจมตีก่อน"],
  "ATTACK_OPPORTUNITY_PASSED": ["Skipped attack", "放弃攻击", "ข้ามการโจมตี"],
  "ATTACK_DECLARED": ["Attack", "宣言攻击", "ประกาศโจมตี"],
  "ATTACK_TARGET_INVALIDATED": ["Invalid target", "攻击目标无效", "เป้าหมายไม่ถูกต้อง"],
  "PRIORITY_PASSED": ["Passed priority", "放弃应对", "ผ่าน"],
  "CHARACTERS_RETREATED_BY_BATTLE": ["Retreated after battle", "战斗撤退", "ถอยหลังต่อสู้"],
  "CHARACTER_BATTLE_RESOLVED": ["Battle resolved", "战斗结算", "จบการต่อสู้"],
  "BREACH_HIT": ["Hit a breach", "破绽命中，获得冲击卡", "โจมตีช่องว่างสำเร็จ"],
  "BATTLE_PHASE_ENDED": ["Battle phase ended", "战斗结束", "จบช่วงต่อสู้"],
  "TURN_RESPONSE_STARTED": ["Turn counter window", "回合结束应对", "ช่วงโต้กลับท้ายเทิร์น"],
  "END_TRIGGERS_PROCESSED": ["End effects resolved", "结束效果已处理", "ทำเอฟเฟกต์ท้ายเทิร์นแล้ว"],
  "TURN_EFFECTS_EXPIRED": ["Effects expired", "临时效果结束", "เอฟเฟกต์หมดอายุ"],
  "DISCARD_TO_LIMIT_REQUESTED": ["Discard to hand limit", "需弃牌至上限", "ทิ้งการ์ดส่วนเกิน"],
  "CARDS_DISCARDED_TO_LIMIT": ["Discarded to hand limit", "已弃至上限", "ทิ้งการ์ดส่วนเกินแล้ว"],
  "TURN_ENDED": ["Turn ended", "结束回合", "จบเทิร์น"],
  "EFFECT_QUEUED": ["Effect queued", "发动效果", "รอใช้เอฟเฟกต์"],
  "EFFECT_PRESENTED": ["Effect activated", "效果展示", "ใช้เอฟเฟกต์"],
  "EFFECT_TARGETS_REQUESTED": ["Choose targets", "选择效果目标", "เลือกเป้าหมาย"],
  "EFFECT_TARGETS_SELECTED": ["Targets chosen", "选定效果目标", "เลือกเป้าหมายแล้ว"],
  "EFFECT_TARGETS_CANCELLED": ["Effect cancelled", "取消效果", "ยกเลิกเอฟเฟกต์"],
  "EFFECT_RESOLVED": ["Effect resolved", "效果处理完毕", "ทำเอฟเฟกต์แล้ว"],
  "TRIGGER_ORDER_REQUESTED": ["Choose trigger order", "选择触发顺序", "เลือกลำดับเอฟเฟกต์"],
  "TRIGGERS_ORDERED": ["Trigger order confirmed", "确认触发顺序", "ยืนยันลำดับเอฟเฟกต์"],
  "OPTIONAL_EFFECT_REQUESTED": ["Optional effect", "可选效果", "เอฟเฟกต์เลือกใช้"],
  "OPTIONAL_EFFECT_CHOSEN": ["Effect choice made", "确认效果选择", "ตัดสินใจแล้ว"],
  "STATE_BASED_RETREAT": ["Retreated at zero power", "战力归零撤退", "ถอยเพราะพลังเป็นศูนย์"],
  "CARD_ATTACHED": ["Attached", "结附", "แนบการ์ด"],
  "CARD_MOVED_BY_EFFECT": ["Moved by effect", "效果移动", "ย้ายด้วยเอฟเฟกต์"],
  "CARD_DETACHED": ["Detached", "解除结附", "แยกการ์ด"],
  "KEYWORD_GRANTED": ["Keyword gained", "获得关键词", "ได้รับคีย์เวิร์ด"],
  "KEYWORD_REMOVED": ["Keyword removed", "失去关键词", "เสียคีย์เวิร์ด"],
  "KEYWORD_ACTIVATED": ["Keyword activated", "发动关键词", "ใช้คีย์เวิร์ด"],
  "GAME_WON": ["Winner", "获胜", "ผู้ชนะ"],
  "CARD_MOVED_TO_DECK_TOP": ["Moved to top of deck", "移至卡组顶", "ย้ายไปบนเด็ค"],
  "SUMMON_PAYMENT_FORBIDDEN": ["Cannot pay call cost", "禁止用作号召素材", "ใช้จ่ายค่าร่ายไม่ได้"],
  "HIGH_LEVEL_SUMMON_PAYMENT_FORBIDDEN": ["High-level call restricted", "高等级号召支付受限", "จำกัดการจ่ายค่าร่ายระดับสูง"],
  "CARD_EFFECTS_COPIED": ["Effects copied", "复制效果", "คัดลอกเอฟเฟกต์"],
  "ADDITIONAL_CHARACTER_ATTACK_GRANTED": ["Extra character attack", "追加角色攻击", "โจมตีตัวละครเพิ่ม"],
  "ATTACK_TARGET_REDIRECTED": ["Attack redirected", "攻击目标改变", "เปลี่ยนเป้าโจมตี"],
  "BATTLE_PHASE_SKIP_MARKED": ["Skip battle phase", "跳过战斗阶段", "ข้ามช่วงต่อสู้"],
  "CARD_ATTACK_FORBIDDEN": ["Cannot attack", "无法攻击", "โจมตีไม่ได้"],
  "CARD_MOVE_FORBIDDEN": ["Cannot move", "无法移动", "ย้ายไม่ได้"],
  "DECK_CARDS_REORDERED": ["Deck reordered", "调整卡组顺序", "เรียงเด็คใหม่"],
};

export function battleLabel(key: string, translate: Translate): string {
  const row = Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : undefined;
  return row ? translate(...row) : key;
}

type Prompt = Pick<Exclude<PendingDecisionV2, { kind: "MULLIGAN" }>, "kind" | "prompt" | "min" | "max"> & {
  requiredLevel?: number;
  choiceKind?: string;
};

export function battlePrompt(decision: Prompt, t: Translate): string {
  const { prompt, kind, min, max } = decision;
  if (kind === "SUMMON_PAYMENT") {
    const lv = decision.requiredLevel;
    return t(`Retreat cards with a combined level of exactly ${lv}.`, prompt, `เลือกการ์ดถอยทัพให้มี Lv รวมเท่ากับ ${lv} พอดี`);
  }
  if (kind === "DISCARD_TO_LIMIT") return t(`Discard ${min} from your hand.`, prompt, `ทิ้งการ์ดบนมือ ${min} ใบ`);
  if (kind === "OPTIONAL_EFFECT") return t("Resolve this effect?", prompt, "ใช้เอฟเฟกต์นี้หรือไม่");
  const randomBase = /^(?:选择敌方场上 1 张 Lv(\d+) 角色，或)?随机撤退敌方基地 (\d+) 张盖卡$/.exec(prompt);
  if (randomBase) {
    const [, level, n] = randomBase;
    return t(
      `${level ? `Retreat 1 opposing Lv${level} character on the field or randomly` : "Randomly"} retreat ${n} set ${n === "1" ? "card" : "cards"} in the opposing Base.`,
      prompt,
      `${level ? `เลือกให้ตัวละคร Lv${level} 1 ใบในสนามฝ่ายตรงข้ามถอยทัพ หรือ` : ""}สุ่มให้การ์ดคว่ำ ${n} ใบในฐานฝ่ายตรงข้ามถอยทัพ`,
    );
  }
  const coveredAlternative = /^选择敌方场上 1 张 Lv(\d+) 角色，或敌方基地 (\d+) 张盖卡撤退$/.exec(prompt);
  if (coveredAlternative) {
    const [, level, cards] = coveredAlternative;
    return t(
      `Choose 1 Lv${level} character on the opponent’s field or ${cards} face-down Base ${cards === "1" ? "card" : "cards"} to retreat.`,
      prompt,
      `เลือกตัวละคร Lv${level} ในสนามฝ่ายตรงข้าม 1 ใบ หรือการ์ดคว่ำในฐานฝ่ายตรงข้าม ${cards} ใบให้ถอยทัพ`,
    );
  }
  const singleLevel = /^选择敌方场上 1 张 Lv(\d+) 角色撤退$/.exec(prompt);
  if (singleLevel) return t(
    `Choose 1 Lv${singleLevel[1]} character on the opponent’s field to retreat.`,
    prompt,
    `เลือกตัวละคร Lv${singleLevel[1]} ในสนามฝ่ายตรงข้าม 1 ใบให้ถอยทัพ`,
  );
  const covers = /^选择敌方基地 (\d+) 张盖卡撤退$/.exec(prompt);
  if (covers) return t(
    `Choose ${covers[1]} face-down ${covers[1] === "1" ? "card" : "cards"} in your opponent’s Base to retreat.`,
    prompt,
    `เลือกการ์ดคว่ำในฐานฝ่ายตรงข้าม ${covers[1]} ใบให้ถอยทัพ`,
  );
  const translated = battleLabel(prompt, t);
  if (translated !== prompt || !/\p{Script=Han}/u.test(translated)) return translated;
  const count = min === max ? String(min) : `${min}–${max}`;
  if (decision.choiceKind === "field_location") return t("Choose an available location.", prompt, "เลือกตำแหน่งที่ใช้ได้");
  if (decision.choiceKind === "mixed") return t(`Choose ${count} options in the order listed on the card.`, prompt, `เลือก ${count} รายการตามลำดับบนการ์ด`);
  return t(`Choose ${count} eligible targets for this effect.`, prompt, `เลือกเป้าหมายที่ใช้ได้ ${count} รายการสำหรับเอฟเฟกต์นี้`);
}

const errors: Readonly<Record<string, Copy> & Record<CommandErrorCodeV2, Copy>> = {
  INVALID_VIEW: ["Invalid match data. Refresh the page to reconnect.", "对局数据不匹配，请刷新页面重新连接。", "ข้อมูลเกมไม่ตรงกัน โปรดรีเฟรชหน้าเพื่อเชื่อมต่ออีกครั้ง"],
  OPPONENT_PAUSED: ["Take over to finish this choice.", "请接管对局完成这次选择。", "เล่นแทนบอตเพื่อเลือกให้เสร็จ"],
  MANUAL_ONLY: ["Take over to control both sides.", "接管后可操作双方。", "เลือกเล่นแทนเพื่อควบคุมทั้งสองฝ่าย"],
  HISTORY_UNAVAILABLE: ["No move to restore.", "没有可恢复的练习步骤。", "ไม่มีขั้นตอนให้ย้อนกลับ"],
  REPLAY_FORBIDDEN: ["This account cannot view that match.", "当前账号没有这场对局的回放权限。", "บัญชีนี้ไม่มีสิทธิ์ดูเกมนี้"],
  REVIEW_UNAVAILABLE: ["Review unavailable. Reopen from the archive.", "复现连接或授权已失效，请从对局档案重新进入。", "ไม่สามารถเปิดได้ โปรดเข้าจากคลังการแข่งขันอีกครั้ง"],
  REPLAY_NOT_FOUND: ["Match not archived yet or replay expired.", "对局尚未归档或录像已过保留期。", "ยังไม่ได้เก็บรีเพลย์หรือรีเพลย์หมดอายุแล้ว"],
  REPLAY_INTEGRITY_FAILED: ["Replay verification failed.", "录像校验失败，无法播放。", "การตรวจสอบรีเพลย์ล้มเหลว"],
  REPLAY_UNAVAILABLE: ["Couldn’t load match data. Try again.", "对局记录加载失败，请重试。", "โหลดข้อมูลการแข่งขันไม่ได้ โปรดลองอีกครั้ง"],
  GAME_FINISHED: ["The match has ended.", "对局已结束。", "เกมจบแล้ว"],
  STALE_REVISION: ["The board changed. Choose again.", "场面已变化，请重新选择。", "สนามเปลี่ยนแล้ว โปรดเลือกใหม่"],
  INVALID_FLOW: ["This action is unavailable in this phase.", "当前阶段无法这样操作。", "ใช้คำสั่งนี้ในช่วงนี้ไม่ได้"],
  NOT_DECISION_ACTOR: ["Wait for the other player to choose.", "请等待对方完成选择。", "รอผู้เล่นอีกฝ่ายเลือก"],
  INVALID_CHOICE_COUNT: ["Check how many items you selected.", "请检查选择的数量。", "ตรวจสอบจำนวนที่เลือก"],
  DUPLICATE_CHOICE: ["Choose each card only once.", "同一张卡只能选择一次。", "เลือกการ์ดแต่ละใบได้ครั้งเดียว"],
  CHOICE_NOT_AVAILABLE: ["That choice is unavailable.", "该选项已失效，请重新选择。", "ตัวเลือกนี้ใช้ไม่ได้"],
  WRONG_ACTOR: ["Wait for your turn to act.", "请等待轮到你操作。", "รอจนถึงตาคุณ"],
  INVALID_SOURCE: ["That card cannot perform this action.", "这张卡暂时无法这样使用。", "การ์ดนี้ใช้คำสั่งนี้ไม่ได้"],
  INVALID_TARGET: ["Choose a valid target or position.", "请选择可用的目标或位置。", "เลือกเป้าหมายหรือตำแหน่งที่ถูกต้อง"],
  LIMIT_REACHED: ["Action limit reached.", "已达到本次操作上限。", "ใช้สิทธิ์ครบแล้ว"],
  COST_MISMATCH: ["The selected cards must exactly cover the cost.", "请让所选卡牌的等级总和恰好等于费用。", "เลือกการ์ดให้จ่ายค่าร่ายพอดี"],
  CARD_ENTERED_THIS_TURN: ["Cards placed this turn cannot move between the base and battle zones.", "本回合进场的角色不能在基地与战区之间移动。", "การ์ดที่ลงเทิร์นนี้ย้ายระหว่างฐานกับสนามรบไม่ได้"],
  CARD_ALREADY_MOVED: ["This card already moved this turn.", "该角色本回合已移动。", "การ์ดนี้ย้ายแล้วในเทิร์นนี้"],
  CARD_MOVE_FORBIDDEN: ["This character cannot move this turn.", "该角色本回合不能移动。", "ตัวละครนี้ย้ายไม่ได้ในเทิร์นนี้"],
  STALE_DECISION: ["That choice expired. Choose again.", "本次选择已失效，请重新选择。", "ตัวเลือกหมดอายุแล้ว โปรดเลือกใหม่"],
  INVALID_LAYOUT: ["Check the battle formation.", "请检查战区站位。", "ตรวจสอบรูปขบวน"],
  ATTACK_OUT_OF_RANGE: ["Target out of range.", "目标超出射程。", "เป้าหมายอยู่นอกระยะ"],
  CARD_CANNOT_ATTACK: ["This card cannot attack.", "该角色无法攻击。", "การ์ดนี้โจมตีไม่ได้"],
  EFFECT_NOT_IMPLEMENTED: ["This effect is unavailable.", "此效果暂时无法使用。", "ยังใช้เอฟเฟกต์นี้ไม่ได้"],
  EFFECT_NOT_AVAILABLE: ["The effect conditions are not met.", "尚未满足效果条件。", "ยังไม่ครบเงื่อนไขของเอฟเฟกต์"],
  EFFECT_LOOP_LIMIT: ["This effect cannot continue. Try another move.", "本次效果无法继续，请换一种操作。", "ใช้เอฟเฟกต์ต่อไม่ได้ โปรดลองวิธีอื่น"],
  DECK_EMPTY: ["The deck is empty.", "主卡组已用完。", "เด็คหมดแล้ว"],
  ROOM_REMOVED: ["The host removed you.","房主已将你移出房间。","เจ้าของห้องนำคุณออกแล้ว"],
  ROOM_CLOSED: ["The host closed this room.","房主已解散房间。","เจ้าของห้องปิดห้องแล้ว"],
  ROOM_CHANGED: ["Room changed. Check the seats.","房间已变化，请确认当前席位。","ห้องเปลี่ยนแล้ว โปรดตรวจสอบที่นั่ง"],
  ROOM_OWNER: ["Host only.","仅房主可操作。","สำหรับเจ้าของห้องเท่านั้น"],
  ROOM_NOT_FOUND: ["Room unavailable. Check the code with your friend.", "未找到房间，或对局已开始。请向好友确认房间码。", "เข้าไม่ได้ โปรดตรวจสอบรหัสห้องกับเพื่อน"],
  SELF_MATCH: ["You cannot join your own room.", "不能加入自己创建的房间。", "เข้าร่วมห้องของตัวเองไม่ได้"],
  ALREADY_IN_MATCH: ["You are already in a match.", "你已有一场进行中的对局。", "คุณอยู่ในเกมแล้ว"],
  MATCH_FROZEN: ["Match paused for verification.", "对局已暂停，等待核验。", "พักเกมเพื่อรอตรวจสอบ"],
  PERSISTENCE_CONFLICT: ["Match paused for verification.", "对局已暂停，等待核验。", "พักเกมเพื่อรอตรวจสอบ"],
  PERSISTENCE_FAILED: ["Match save unconfirmed. Please wait.", "暂时无法确认对局是否保存，请稍候。", "ยังยืนยันการบันทึกเกมไม่ได้ โปรดรอสักครู่"],
  INVALID_DECK: ["Check the deck size and copy limits.", "请检查卡组张数和同名卡数量。", "ตรวจสอบขนาดเด็คและจำนวนการ์ดซ้ำ"],
  AUTH_REQUIRED: ["Sign in to continue.", "请先登录。", "ลงชื่อเข้าใช้เพื่อดำเนินการต่อ"],
  RANKED_ACTIVE: ["You already have a ranked game or queue.", "该账号已在排位或排队中。", "บัญชีนี้อยู่ในเกมจัดอันดับหรือกำลังรอคิว"],
  SEASON_CLOSED: ["Season changed or ended. Check ranked play again.", "赛季已切换或结束，请重新查看排位。", "ฤดูกาลเปลี่ยนหรือสิ้นสุดแล้ว โปรดตรวจสอบอีกครั้ง"],
  SEASON_RESTRICTED: ["This deck exceeds a season limit.", "本卡组违反赛季禁限，请调整卡组。", "เด็คนี้เกินข้อจำกัดประจำฤดูกาล"],
  RANKED_UNAVAILABLE: ["Ranked play is temporarily unavailable.", "排位暂时不可用。", "จัดอันดับไม่พร้อมใช้งานชั่วคราว"],
  MATCH_NOT_FOUND: ["Match not found.", "未找到该对局。", "ไม่พบเกม"],
  OBSERVE_DENIED: ["You cannot watch this match.", "你无法观看这场对局。", "คุณไม่มีสิทธิ์ชมเกมนี้"],
  SANDBOX_NOT_FOUND: ["Practice match not found.", "未找到本次练习，请返回大厅重新开始。", "ไม่พบเกมทดลอง"],
  INVALID_ATOMIC_OPERATION: ["Check the selected cards and zones. No changes were made.", "请检查所选卡牌和区域。本次操作未生效。", "ตรวจสอบการ์ดและโซนที่เลือก ยังไม่มีการเปลี่ยนแปลง"],
  STATE_INVARIANT_VIOLATION: ["That setup breaks a game rule. The board is unchanged.", "摆放结果不符合规则，已保留原场面。", "การจัดวางนี้ผิดกฎ สนามยังคงเดิม"],
  SANDBOX_COMMAND_FAILED: ["Practice could not apply this action. Try again.", "本次练习操作未生效，请重试。", "ใช้คำสั่งนี้ในเกมฝึกไม่ได้ โปรดลองอีกครั้ง"],
  SANDBOX_RESUME_DENIED: ["Cannot resume this practice match.", "无法恢复练习，请返回大厅重新开始。", "กลับเข้าเกมทดลองนี้ไม่ได้"],
  RESUME_DENIED: ["Cannot resume this match.", "无法恢复上次对局，请重新开始。", "กลับเข้าเกมนี้ไม่ได้"],
  STALE_CONNECTION: ["Reconnect to continue.", "连接已中断，请刷新页面重试。", "เชื่อมต่อใหม่เพื่อดำเนินการต่อ"],
};

export function battleError(message: string, t: Translate, code?: string): string {
  const match = /^([A-Z_0-9]+)[：:]\s*(.*)$/u.exec(message);
  const key = code ?? match?.[1];
  const detail = match?.[2] ?? message;
  if (key === "INVALID_CASE") return t("Check the case version, signing environment or size. No changes made.",
    "案例版本、签发环境或文件内容不符，或文件过大，原局面已保留。", "ไฟล์ไม่ตรงกับรุ่นหรือใหญ่เกินไป ยังไม่มีการเปลี่ยนแปลง");
  if (key === "INVALID_GM_EDIT") {
    if (detail.includes("空战区")) return t("Choose one empty slot.", "请选择一个空战区，每次仅放置一张。", "เลือกช่องว่างหนึ่งช่อง");
    if (detail.includes("攻击目标")) return t("No legal attack target.", "该角色没有合法攻击目标。", "ไม่มีเป้าหมายที่โจมตีได้");
    if (detail.includes("100 张")) return t("Limit: 100 cards per side.", "每方最多 100 张主卡。", "สูงสุด 100 ใบต่อฝ่าย");
    if (detail.includes("6 张")) return t("Base is full.", "基地最多 6 张。", "ฐานเต็ม");
    if (detail.includes("唯一")) return t("Unique character already present.", "场上已有同名唯一角色。", "มีตัวละครเฉพาะแล้ว");
    return t("Check the active player, phase and selection.", "请检查行动方、当前阶段和所选卡牌，原局面已保留。", "ตรวจสอบผู้เล่น ช่วง และการ์ดที่เลือก");
  }
  if (Object.prototype.hasOwnProperty.call(labels, detail)) return battleLabel(detail, t);
  const row = key && Object.prototype.hasOwnProperty.call(errors, key) ? errors[key] : undefined;
  if (row) return t(...row);
  return t("That didn’t work. Please try again.", "操作未成功，请重试。", "ทำรายการไม่สำเร็จ โปรดลองอีกครั้ง");
}

const operationNames: Readonly<Record<string, string>> = {
  DRAW: "จั่ว", DISCARD: "ทิ้งการ์ด", DISCARD_DECK_TOP: "ทิ้งการ์ดบนเด็ค", BANISH_DECK_TOP: "ตัดการ์ดบนเด็ค",
  REVEAL_RANDOM_HAND: "สุ่มเปิดการ์ดบนมือ", RETREAT_RANDOM_BASE_COVERED: "สุ่มถอยการ์ดคว่ำในฐาน", COVER_RANDOM_HAND: "สุ่มคว่ำการ์ดบนมือ",
  RETREAT: "ถอยทัพ", BANISH: "ตัดไปวอยด์", MOVE_TO_BASE: "วางที่ฐาน", PLACE_FIELD: "วางในสนามรบ",
  COVER: "คว่ำ", REVEAL: "เปิดเผย", FLIP_BASE_FACE_UP: "หงายการ์ดฐาน", MOVE_TO_DECK_BOTTOM: "ย้ายไปใต้เด็ค",
  MOVE_TO_DECK_TOP: "ย้ายไปบนเด็ค", MOVE_FIELD: "ย้ายในสนาม", MOVE_BATTLE_BASE: "ย้ายระหว่างฐานกับสนามรบ",
  RETURN_TO_HAND: "กลับขึ้นมือ", MOVE_TO_HAND: "เพิ่มขึ้นมือ", SWAP_POSITIONS: "สลับตำแหน่ง",
  ADD_MODIFIER: "ปรับค่า", REMOVE_MODIFIER: "ลบการปรับค่า", GRANT_KEYWORD: "เพิ่มคีย์เวิร์ด", REMOVE_KEYWORD: "ลบคีย์เวิร์ด",
  ATTACH: "แนบ", DETACH: "แยก", MARK_EFFECT_USED: "บันทึกการใช้เอฟเฟกต์", FORBID_SUMMON_PAYMENT: "ห้ามใช้จ่ายค่าร่าย",
  FORBID_HIGH_LEVEL_SUMMON_PAYMENT: "ห้ามใช้จ่ายค่าร่ายระดับสูง", FORBID_MOVE: "ห้ามย้าย", REORDER_DECK_CARDS: "เรียงเด็คใหม่",
  GRANT_COPIED_EFFECTS: "คัดลอกเอฟเฟกต์", GRANT_ADDITIONAL_CHARACTER_ATTACK: "ให้โจมตีตัวละครเพิ่ม", REDIRECT_ATTACK_TARGET: "เปลี่ยนเป้าโจมตี",
  BANISH_RANDOM_COVERED: "สุ่มตัดการ์ดคว่ำไปวอยด์", GRANT_EXTRA_ATTACK: "เพิ่มโอกาสโจมตี",
  GRANT_ACTIVATION: "เพิ่มจำนวนครั้งที่ใช้เอฟเฟกต์", LOSE_KEYWORD: "สูญเสียการสกัดกั้น", AMPLIFY_POWER_LOSS: "เพิ่มค่าพลังที่ลดลง",
  SKIP_BATTLE_PHASE: "ข้ามช่วงต่อสู้", FORBID_ATTACK: "ห้ามโจมตี",
};

export function operationLabel(atom: { kind: string; label: string }, t: Translate) {
  return t(atom.kind.replace(/_/g, " "), atom.label, operationNames[atom.kind] ?? atom.kind);
}

export function sandboxLogLabel(label: string, t: Translate): string {
  const rejected = / · 拒绝 ([A-Z_0-9]+)$/.exec(label);
  if (rejected) return t(`Rejected · ${rejected[1]}`, label, `ปฏิเสธ · ${rejected[1]}`);
  const translated = battleLabel(label, t);
  return /\p{Script=Han}/u.test(translated) ? t("Practice action", label, "คำสั่งเกมทดลอง") : translated;
}
