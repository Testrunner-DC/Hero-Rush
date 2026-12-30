import type { Translate } from "../i18n/locale";

type Policy = { title:string; summary:string; sections:[string,string][] };

export function policyText(page:"terms"|"privacy", t:Translate): Policy {
  if (page === "privacy") return privacy(t);
  return {
    title:t("Terms of Service","服务条款","ข้อกำหนดการใช้บริการ"),
    summary:t(
      "HeroRushArena is a non-commercial site run by players. Use it to look up cards, build decks and play Marvel – Hero Rush. Our matches, rankings and events are independent of the official game.",
      "斗界竞技场（HeroRushArena）由玩家自建，为《超英击战》爱好者提供查卡、组卡和在线对战服务。本站为非商业项目，站内对局、排名和赛事均不代表官方。",
      "HeroRushArena เป็นเว็บไซต์ที่ผู้เล่นจัดทำขึ้นโดยไม่แสวงหากำไร สำหรับค้นหาการ์ด จัดเด็ค และเล่น Marvel – Hero Rush การแข่ง อันดับ และกิจกรรมบนเว็บไซต์ไม่ใช่ผลอย่างเป็นทางการของผู้จัดจำหน่าย"
    ),
    sections:[
      [t("Your account","账号和安全","บัญชีและความปลอดภัย"), t(
        "Use your own account. Keep your password and recovery link private. Do not impersonate another player, an administrator or the publisher. If you are a minor, review these terms and the privacy policy with a guardian before signing up.",
        "请使用本人的账号，妥善保管密码和恢复链接。不要冒用其他玩家、管理员或官方的身份。未成年玩家请先与监护人共同阅读本条款和隐私政策，再决定是否注册。",
        "ใช้บัญชีของตนเอง เก็บรหัสผ่านและลิงก์กู้คืนเป็นความลับ อย่าแอบอ้างเป็นผู้เล่นคนอื่น ผู้ดูแล หรือผู้จัดจำหน่าย หากยังไม่บรรลุนิติภาวะ โปรดอ่านข้อกำหนดและนโยบายความเป็นส่วนตัวกับผู้ปกครองก่อนสมัคร"
      )],
      [t("Fair play","公平对战","การเล่นอย่างยุติธรรม"), t(
        "Do not automate play, exploit bugs, arrange results, farm rewards or use spectator information to gain an unfair advantage. In events, also follow the published event rules. To question a ruling, submit the match ID and turn through match feedback.",
        "禁止使用外挂代打、利用漏洞、串通胜负、刷分刷奖励，或利用观战信息获取不公平优势。参加赛事还须遵守该赛事公布的规则。对结算有疑问时，请通过对局反馈注明对局号和回合。",
        "ห้ามใช้โปรแกรมเล่นแทน ใช้บั๊กให้ได้เปรียบ ล็อกผล ปั๊มคะแนนหรือรางวัล หรือใช้ข้อมูลจากผู้ชมเพื่อเอาเปรียบคู่แข่ง โปรดทำตามกฎของแต่ละรายการ หากสงสัยผลตัดสิน ให้แจ้งหมายเลขเกมและเทิร์นผ่านเมนูแจ้งปัญหาในเกม"
      )],
      [t("Chat and shared decks","交流与分享","การแชตและแชร์เด็ค"), t(
        "Only post content you may share. Do not harass others, spam, deceive players or expose private information. A deck you publish can be viewed and copied by others. Removing it cannot recall copies they have saved.",
        "请只发布有权分享的内容。不得骚扰、辱骂、刷屏、诈骗或披露他人隐私。卡组发布到广场后，其他玩家可以查看和复制。取消发布不能收回他人已保存的副本。",
        "โพสต์เฉพาะเนื้อหาที่คุณมีสิทธิ์แชร์ ห้ามคุกคาม ด่าทอ ส่งข้อความรบกวน หลอกลวง หรือเปิดเผยข้อมูลส่วนตัวของผู้อื่น ผู้เล่นอื่นดูและคัดลอกเด็คที่เผยแพร่ได้ การยกเลิกเผยแพร่ไม่ลบสำเนาที่ผู้อื่นเก็บไว้"
      )],
      [t("Points and cosmetics","积分与外观","คะแนนและของตกแต่ง"), t(
        "Points, alternate art, avatars and card backs are for use on this site. They have no cash redemption or physical card value. Do not trade them for money. We may correct duplicate or erroneous awards after review.",
        "积分、异画、头像和卡背仅限站内使用，不能兑换现金或实体卡牌，请勿私下交易。因重复结算、系统错误或违规取得的奖励，经核实后可予以更正。",
        "คะแนน ภาพการ์ดแบบพิเศษ อวาตาร์ และหลังการ์ดใช้ได้เฉพาะบนเว็บไซต์ แลกเป็นเงินหรือการ์ดจริงไม่ได้ ห้ามซื้อขายด้วยเงินจริง เราอาจแก้ไขรางวัลที่ซ้ำ ผิดพลาด หรือได้มาผิดกติกาหลังตรวจสอบ"
      )],
      [t("Cards and rulings","卡牌与规则","การ์ดและคำตัดสิน"), t(
        "Characters, trademarks, card text and art belong to their respective rights holders. The site grants no license to reuse them. We follow the latest official rules, preferring English for the same edition. If our translation or implementation differs, consult the official ruling.",
        "角色、商标、卡牌文本与美术作品归各自权利人所有。本站展示不构成对外授权。本站按最新官方规则实现对战，同一版本优先参考英文文本。译文、模拟结果与官方裁定不一致时，以官方裁定为准。",
        "ตัวละคร เครื่องหมายการค้า ข้อความและภาพบนการ์ดเป็นของเจ้าของสิทธิ์แต่ละราย การแสดงบนเว็บไซต์ไม่ใช่การอนุญาตให้นำไปใช้ต่อ เรายึดกฎทางการล่าสุดและใช้ภาษาอังกฤษเป็นหลักเมื่อเป็นฉบับเดียวกัน หากคำแปลหรือระบบต่างจากคำตัดสินทางการ ให้ยึดคำตัดสินทางการ"
      )],
      [t("Moderation and changes","违规处理与服务变更","การดูแลและการเปลี่ยนแปลง"), t(
        "We may remove content, restrict chat or play, or suspend accounts for violations. Maintenance or updates can interrupt play or affect older replays. Check the update log for changes and the site banner for maintenance notices.",
        "对违规行为，本站可视情况移除内容、限制发言或对战、暂停账号使用。维护和版本更新可能影响开局、重连或旧回放。功能变化请查看更新日志，维护时间以站内公告为准。",
        "เมื่อพบการละเมิด เราอาจลบเนื้อหา จำกัดการแชตหรือการเล่น หรือระงับบัญชี การบำรุงรักษาและอัปเดตอาจกระทบการเริ่มเกม การเชื่อมต่อใหม่ หรือรีเพลย์เก่า โปรดดูบันทึกการอัปเดตและประกาศบำรุงรักษาบนเว็บไซต์"
      )],
      [t("Appeals and rights requests","申诉与权利人联系","การอุทธรณ์และแจ้งสิทธิ์"), t(
        "Contact the HeroRushArena team through {feedback}, even as a guest. For an appeal, include the match or ticket number. For a rights concern, identify the page, work and rights involved. Never send a password or recovery link.",
        "你可以通过{feedback}联系斗界竞技场运营团队，游客也可提交。申诉请附对局号或工单号；权利人如需更正或移除内容，请说明页面、作品及权利依据。请勿发送密码或恢复链接。",
        "ติดต่อทีม HeroRushArena ผ่าน{feedback} ได้แม้ไม่ได้เข้าสู่ระบบ หากอุทธรณ์ โปรดระบุหมายเลขเกมหรือคำร้อง หากแจ้งเรื่องสิทธิ์ โปรดระบุหน้าเว็บ ผลงานและสิทธิ์ที่เกี่ยวข้อง อย่าส่งรหัสผ่านหรือลิงก์กู้คืน"
      )],
    ]
  };
}

function privacy(t:Translate): Policy {
  return {
    title:t("Privacy Policy","隐私政策","นโยบายความเป็นส่วนตัว"),
    summary:t(
      "This policy explains how the HeroRushArena team uses information when you browse, sign in, play and send feedback. You can read these pages and look up cards without registering.",
      "本政策说明斗界竞技场（HeroRushArena）运营团队在你浏览、登录、对战和提交反馈时如何使用信息。阅读本站条款、隐私政策和查询卡牌无需注册。",
      "นโยบายนี้อธิบายวิธีที่ทีม HeroRushArena ใช้ข้อมูลเมื่อคุณเข้าชม เข้าสู่ระบบ เล่นเกม หรือส่งความคิดเห็น คุณอ่านข้อกำหนด นโยบายนี้ และค้นหาการ์ดได้โดยไม่ต้องสมัคร"
    ),
    sections:[
      [t("Accounts and sign-in","账号与登录","บัญชีและการเข้าสู่ระบบ"), t(
        "We use your username, account ID, nickname and profile settings to identify you and display your profile. Supabase handles authentication and stores account data. New accounts use a username, not a personal email address. Recovery links are private credentials.",
        "本站使用账号名、账号标识、昵称和个人设置来识别身份、展示资料。账号认证和相关数据存储使用 Supabase。新注册使用账号名，无需提供个人邮箱。恢复链接可用于重置密码，请像保管密码一样保管它。",
        "เราใช้ชื่อบัญชี รหัสบัญชี ชื่อเล่นและการตั้งค่าเพื่อระบุตัวและแสดงโปรไฟล์ ใช้ Supabase สำหรับยืนยันตัวตนและเก็บข้อมูลบัญชี บัญชีใหม่ใช้ชื่อบัญชี ไม่ต้องระบุอีเมลส่วนตัว โปรดเก็บลิงก์กู้คืนเป็นความลับเช่นเดียวกับรหัสผ่าน"
      )],
      [t("What others can see","其他玩家能看到什么","ข้อมูลที่ผู้เล่นอื่นเห็น"), t(
        "Other players can see your nickname and avatar in rooms, matches and chat. Public decks, public messages, rankings, ranked announcements and event results may identify you. Friend connections and private messages are stored to deliver social features. Avoid posting personal details.",
        "房间、对战和聊天会展示你的昵称和头像。你发布的卡组、公共聊天内容、排行榜、排位广播和赛事成绩可能带有你的昵称。为提供社交功能，本站会保存好友关系和私信内容。请勿在公开区域填写真实联系方式。",
        "ผู้เล่นอื่นเห็นชื่อเล่นและอวาตาร์ในห้อง เกม และแชต เด็คที่เผยแพร่ ข้อความสาธารณะ อันดับ ข่าวจัดอันดับ และผลการแข่งขันอาจแสดงชื่อเล่น เราเก็บรายชื่อเพื่อนและข้อความส่วนตัวเพื่อให้บริการสื่อสาร หลีกเลี่ยงการเผยข้อมูลติดต่อในที่สาธารณะ"
      )],
      [t("Decks, matches and rewards","卡组、对局与奖励","เด็ค เกม และรางวัล"), t(
        "We use saved decks, match IDs, actions, timestamps and results for play, reconnection, replays, rankings and event records. We also use match data to calculate card statistics. Mission progress, point transactions, redemptions and cosmetic selections let us grant rewards and check mistakes.",
        "本站处理保存的卡组、对局号、操作、时间和胜负，用于对战、重连、回放、排位和赛事记录，并汇总卡牌使用情况。任务进度、积分流水、兑换记录及外观选择用于发放奖励、展示外观和核对异常。",
        "เราใช้เด็คที่บันทึก หมายเลขเกม การเล่น เวลาและผลเกมสำหรับการเล่น เชื่อมต่อใหม่ รีเพลย์ จัดอันดับ บันทึกการแข่งขัน และสรุปสถิติการ์ด เราใช้ความคืบหน้าภารกิจ ประวัติคะแนน การแลก และของตกแต่งเพื่อให้รางวัล แสดงผลและตรวจสอบข้อผิดพลาด"
      )],
      [t("Spectating and review","观战、回放与复核","การชมเกมและตรวจสอบย้อนหลัง"), t(
        "Public spectators see only public information, not unrevealed hands or face-down cards. Players can access replays of their own recorded games. To investigate disputes or bugs, authorized staff can review records and reproduce a game with both hands and deck order visible. Access is logged.",
        "公开观战只展示公开信息，不展示未公开的手牌和盖卡内容。普通玩家只能调取本人参与且仍有录像的对局。处理争议或排查问题时，获授权人员可读取档案，并在隔离沙盒复现双方手牌和牌序。此类访问会留下审计记录。",
        "ผู้ชมทั่วไปเห็นเฉพาะข้อมูลสาธารณะ ไม่เห็นไพ่ในมือหรือไพ่คว่ำที่ยังไม่เปิด ผู้เล่นเรียกดูรีเพลย์ของเกมที่ตนเล่นได้หากยังมีข้อมูล เจ้าหน้าที่ที่ได้รับอนุญาตอาจตรวจสอบข้อพิพาทหรือบั๊กโดยจำลองเกมแยกต่างหาก ซึ่งเห็นไพ่ในมือและลำดับเด็คทั้งสองฝ่าย ระบบบันทึกการเข้าถึงเหล่านี้"
      )],
      [t("Storage and retention","保存与清理","ระยะเวลาจัดเก็บ"), t(
        "Account and collection data support your ongoing use. A ranked, casual or private replay may be pruned after seven days or when it falls outside both players’ latest ten games in that mode. Event or issue reviews may extend retention. Removing a replay does not remove the result or statistics.",
        "账号、卡组和收藏等数据用于持续提供账号服务。排位、休闲和好友对局结束超过 7 天，或已不在双方各自该模式最近 10 局内，录像就可能被清理。赛事或工单复核所需的录像可能延长保存。录像清理后，胜负记录和统计仍会保留。",
        "เราเก็บข้อมูลบัญชี เด็คและของสะสมเพื่อให้บริการต่อเนื่อง รีเพลย์เกมจัดอันดับ เกมทั่วไปหรือเกมส่วนตัวอาจถูกลบเมื่อเกิน 7 วัน หรือเมื่อหลุดจาก 10 เกมล่าสุดในโหมดนั้นของทั้งสองคน อาจเก็บนานขึ้นเพื่อตรวจสอบการแข่งขันหรือคำร้อง ผลและสถิติยังคงอยู่หลังลบรีเพลย์"
      )],
      [t("Your browser and service providers","浏览器存储与技术服务","เบราว์เซอร์และผู้ให้บริการ"), t(
        "Browser storage keeps preferences, session and reconnect information, drafts and read status. Clearing site data may sign you out or erase local drafts, but does not delete server records. Hosting, authentication and card image services may process your IP address and request details to deliver content and protect the service.",
        "浏览器会保存偏好、登录和重连信息、构筑草稿及已读状态。清除站点数据可能让你退出登录或丢失本机草稿，不会删除服务端记录。托管、身份认证及卡图分发服务在提供内容和保障安全时，可能处理 IP 地址及请求信息。",
        "เบราว์เซอร์เก็บการตั้งค่า ข้อมูลเข้าสู่ระบบและเชื่อมต่อใหม่ ร่างเด็คและสถานะการอ่าน การล้างข้อมูลเว็บไซต์อาจทำให้ออกจากระบบหรือสูญเสียร่างในเครื่อง แต่ไม่ลบข้อมูลบนเซิร์ฟเวอร์ ผู้ให้บริการโฮสติ้ง ยืนยันตัวตนและส่งภาพการ์ดอาจประมวลผล IP และรายละเอียดคำขอเพื่อให้บริการและดูแลความปลอดภัย"
      )],
      [t("Feedback and your choices","反馈与个人信息请求","ข้อเสนอแนะและคำขอเกี่ยวกับข้อมูล"), t(
        "Use {feedback} to request access, correction, deletion or account closure. We may need to verify account ownership. Feedback records your description and page category; match feedback also links the game and selected step. Keep your ticket number and check My feedback. Never include passwords or recovery codes.",
        "如需查阅、更正、删除个人信息或申请注销账号，请通过{feedback}联系运营团队。处理前可能需要核实账号归属。反馈会记录你的描述和页面类别；对局反馈还会关联对局及所选步骤。请保留工单号，通过「我的反馈」查看进度，切勿提交密码或恢复凭证。",
        "หากต้องการดู แก้ไข ลบข้อมูล หรือขอปิดบัญชี โปรดติดต่อทีมงานผ่าน{feedback} เราอาจต้องยืนยันเจ้าของบัญชี ระบบบันทึกคำอธิบายและประเภทหน้าเว็บ การแจ้งปัญหาในเกมจะเชื่อมโยงเกมและขั้นตอนที่เลือกด้วย เก็บเลขคำร้องไว้และดูสถานะในความคิดเห็นของฉัน อย่าส่งรหัสผ่านหรือรหัสกู้คืน"
      )],
    ]
  };
}
