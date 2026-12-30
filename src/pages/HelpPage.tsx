import TutorialDuel from "../components/TutorialDuel";
import TutorialCard from "../components/TutorialCard";
import { tutorialUrl } from "../battle-v2/tutorialLaunch";
import TutorialRange from "../components/TutorialRange";
import TutorialLessons from "../components/TutorialLessons";
import CoverArt from "../components/CoverArt";
import "../design/guide.css";
import "../design/workspace.css";
import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";

export default function HelpPage() {
  const { t } = useLocale();
  const modes = [
    {
      title: t("Friend room", "好友房", "ห้องเพื่อน"),
      body: t(
        "Share the invite link or six-character code. Open the link, choose your deck and confirm to join.",
        "创建房间后分享邀请链接或六位房间码。打开链接会自动填入房间码，选好卡组后确认加入。",
        "ส่งลิงก์เชิญหรือรหัสห้อง 6 ตัวให้เพื่อน เปิดลิงก์เพื่อกรอกรหัสอัตโนมัติแล้วเลือกเด็คและกดเข้าห้อง",
      ),
    },
    {
      title: t("Casual", "休闲匹配", "จับคู่"),
      body: t(
        "Sign in, select your deck and choose Find a match.",
        "登录后选择卡组，点「进入休闲匹配」，等待另一位玩家。",
        "ลงชื่อเข้าใช้ เลือกเด็คแล้วกดค้นหาคู่แข่ง",
      ),
    },
    {
      title: t("Ranked", "排位", "จัดอันดับ"),
      body: t(
        "Sign in to check your season points and the leaderboard, then queue for a ranked match.",
        "登录后可以查看本赛季积分和排行榜，选择卡组后加入排位队列。",
        "ลงชื่อเข้าใช้เพื่อดูคะแนนประจำฤดูกาลและอันดับ จากนั้นเลือกเด็คและเข้าคิวเล่นจัดอันดับ",
      ),
    },
    {
      title: t("Practice", "练习", "ฝึกเล่น"),
      body: t(
        "Enable the guide in Practice or GM to see who plays next and which cards to try. Play both sides or choose Easy, Standard or Advanced. Advanced plans its opening hand, calls and responses using only the cards it can see. Pause and step through its moves. Take over in GM to reveal both hands and finish manually. Undo up to 16 moves. Save up to three positions in GM to try different lines. A new move or a restore clears redo. Replay the same opening or shuffle again. Both options clear all positions. Practice games stay out of match history.",
        "在练习或 GM 面板开启新手引导，可查看当前操作方和可选卡牌。可以操作双方，也可选入门、标准或进阶陪练。进阶陪练会根据可见信息规划起手、号召和应对。陪练行动时能暂停或单步推进，在 GM 面板接管后可查看双方手牌并手动完成本局。支持撤销或重做最近 16 步。在 GM 面板最多保存三个局面，就能回到同一步尝试不同打法。改走其他路线或读档会清空重做记录。你可以重试同一开局或随机重开，两者都会清除存点。练习不计入战绩。",
        "เปิดคำแนะนำในโหมดฝึกหรือแผง GM เพื่อดูฝ่ายที่เล่นและการ์ดที่เลือกได้ เล่นเองทั้งสองฝ่ายหรือเลือกบอตระดับง่าย มาตรฐาน หรือขั้นสูง บอตขั้นสูงวางแผนมือเริ่มต้น การเรียก และการตอบโต้จากข้อมูลที่มองเห็นเท่านั้น หยุดบอตและเดินทีละขั้นได้ เลือกเล่นแทนในแผง GM เพื่อเปิดมือและเล่นเองจนจบเกม ย้อนกลับหรือทำซ้ำได้สูงสุด 16 ขั้น บันทึกได้สามจุดในแผง GM เพื่อทดลองวิธีเล่นอื่น การเดินใหม่หรือโหลดจุดบันทึกจะล้างรายการทำซ้ำ เลือกเล่นซ้ำด้วยมือเดิมหรือสับไพ่ใหม่ได้ ทั้งสองแบบจะล้างจุดบันทึก เกมฝึกไม่บันทึกในประวัติ",
      ),
    },
  ];
  const limits = [
    ["50", t("Characters in the main deck", "主卡组角色卡", "การ์ดตัวละครในเด็คหลัก")],
    ["≤ 2", t("Colors", "颜色种类", "จำนวนสี")],
    ["≤ 3", t("Copies per full name", "每个完整卡名的张数", "จำนวนใบต่อชื่อเต็ม")],
    ["9", t("Rush cards added for play", "开局自动配备的冲击卡", "การ์ดรัชที่ระบบเพิ่มให้ตอนเล่น")],
  ];
  const linkClass = "text-sm font-bold underline";

  return (
    <div className="hra-teaching h-full overflow-y-auto scrollbar-thin">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8">
        <header className="hra-guide-head space-y-3">
          <div className="hra-guide-art" aria-hidden="true">
            <div><CoverArt cardId="BP01-072-MR" alt="" /></div>
            <div><CoverArt cardId="BP01-039-MR" alt="" /></div>
          </div>
          <h1>{t("Tutorial", "教学", "สอนเล่น")}</h1>
          <p>{t("Attack empty positions to score. Fill your timeline with nine Rush cards to win. Try a guided match against a beginner bot.", "攻击空位，抢占时间线。先放满 9 张冲击卡就能获胜。跟着引导和入门陪练打一局。", "โจมตีช่องว่างเพื่อเพิ่มการ์ดรัชในไทม์ไลน์ ครบ 9 ใบก่อนก็ชนะ ลองเล่นกับบอตเริ่มต้นพร้อมคำแนะนำ")}</p>
          <div className="hra-lesson-actions">
            <Link to={tutorialUrl("guided")} className="hra-start-lesson">{t("Guided match","整局教学","ฝึกเต็มเกม")} →</Link>
            <a href="https://www.bilibili.com/video/BV1dq7Q6SEmo/" target="_blank" rel="noopener noreferrer">
              ▷ {t("Video · 中文","官方视频","วิดีโอ · 中文")} 07:43 ↗
            </a>
          </div>
        </header>
        <div className="hra-reference">
          <Link to="/rules">{t("Rulings & errata", "裁定与勘误", "คำตัดสินและคำแก้ไข")} →</Link>
          <Link to="/search">{t("Card archive","查卡","การ์ด")} →</Link>
        </div>
        <TutorialLessons/>
        <section className="hra-guide-basics">
          <h2>{t("Read the card and the board","看懂卡面与战场","อ่านการ์ดและสนาม")}</h2>
          <TutorialCard/>
          <TutorialRange/>
          <TutorialDuel/>
        </section>
        <h2>{t("More help", "更多帮助", "ข้อมูลเพิ่มเติม")}</h2>
        {modes.map(({title,body}) => <details key={title}><summary>{title}</summary><p>{body}</p></details>)}
        <details>
          <summary>{t("Build your own deck", "组建自己的卡组", "จัดเด็คของคุณเอง")}</summary>
          <dl className="my-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {limits.map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse justify-end border-l-2 border-red-200 pl-3">
                <dt className="text-xs leading-5 text-slate-600">{label}</dt>
                <dd className="text-xl font-bold text-red-700">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "Find a card by number, or open a starter deck and save a copy under a new name. Matching full names share the copy limit across printings, even with different card numbers.",
              "按卡号查找卡牌，或打开一套预组，修改后另存为新名称。完整卡名相同的卡牌共用张数上限，包括不同卡号和异画。",
              "ค้นหาการ์ดด้วยรหัส หรือเปิดเด็คเริ่มต้นแล้วบันทึกสำเนาด้วยชื่อใหม่ การ์ดที่ชื่อเต็มตรงกันนับจำนวนรวมกัน แม้ภาพหรือรหัสจะต่างกัน",
            )}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {t(
              "In the deck builder, choose Import to paste an HRA share link or MHR Deck compact code. MHR imports require supported character cards. Check the deck, then save it before returning to the lobby.",
              "在「卡组 → 我的卡组」粘贴本站分享码或 MHR Deck 紧凑码。MHR 导入仅支持本地卡池中的角色卡。检查卡组并保存，再回到大厅选用。",
              "ในหน้าจัดเด็ค กดนำเข้าแล้ววางลิงก์แชร์ของเว็บนี้หรือรหัสแบบย่อของ MHR Deck รหัส MHR ใช้ได้กับตัวละครในคลังนี้เท่านั้น ตรวจสอบและบันทึกเด็คก่อนกลับไปเลือกในล็อบบี้",
            )}
          </p>
          <nav className="mt-4 flex flex-wrap gap-x-6 gap-y-3" aria-label={t("Deck tools", "组卡工具", "เครื่องมือจัดเด็ค")}>
            <Link to="/search" className={linkClass}>{t("Find cards", "查找卡牌", "ค้นหาการ์ด")} →</Link>
            <Link to="/plaza" className={linkClass}>{t("Browse decks", "浏览卡组", "ดูเด็ค")} →</Link>
          </nav>
        </details>

        <section className="py-6">
          <h2 className="text-lg font-bold">{t("Card text and rulings", "卡效与规则判定", "ข้อความการ์ดและการตัดสิน")}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {t(
              "Use the latest official rules and card text. Where the same version is available in English, use English. Rules engine baseline: 1.04. Changing language or card art never changes a ruling.",
              "以最新官方规则和卡效为准，同版有英文时优先英文。模拟器以综合规则 1.04 为基准。切换语言和卡图不影响判定。",
              "ยึดกฎและข้อความการ์ดทางการล่าสุด หากมีภาษาอังกฤษในรุ่นเดียวกันให้ใช้ภาษาอังกฤษ ระบบใช้กฎฉบับ 1.04 เป็นหลัก การเปลี่ยนภาษาหรือภาพการ์ดไม่มีผลต่อการตัดสิน",
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
            <a href="https://www.marvelherorush.com/en/cards" target="_blank" rel="noopener noreferrer" className={linkClass}>
              {t("Official English card list", "官方英文卡表", "รายการการ์ดภาษาอังกฤษทางการ")} ↗
            </a>
            <a href="https://mp.weixin.qq.com/s/H6qP1xEqEdrn3ITbZ3h3PA" target="_blank" rel="noopener noreferrer" className={linkClass}>
              {t("Comprehensive rules 1.04 (Chinese)", "官方综合规则书 1.04", "กฎฉบับเต็ม 1.04 (ภาษาจีน)")} ↗
            </a>
            <a href="https://www.marvelherorush.com/en/play-rules" target="_blank" rel="noopener noreferrer" className={linkClass}>
              {t("English quick start rules", "官方英文快速入门规则", "กฎเริ่มเล่นฉบับภาษาอังกฤษ")} ↗
            </a>
            <Link to="/settings" className={linkClass}>{t("Language settings", "语言设置", "ตั้งค่าภาษา")} →</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
