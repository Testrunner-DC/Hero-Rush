// Display translations only. These summaries do not drive gameplay.
// SP01-065 uses the same two abilities as SP01-064 in the English catalog.
const swapEffects = {
  en: "ACTI [FIELD, once per turn] Swap this with the Web character it is attached to. If you do, this gains AIR STRIKE this turn.\nTRIG [FIELD, once per turn] At the start of the enemy turn, swap this with 1 of its Web attachments. If you do, the character this is now attached to gains BLOCK this turn.",
  th: "ACTI [สนาม เทิร์นละครั้ง] สลับใบนี้กับตัวละครใยแมงมุมที่ใบนี้แนบอยู่ หากทำเช่นนั้น ใบนี้ได้รับโจมตีทางอากาศในเทิร์นนี้\nTRIG [สนาม เทิร์นละครั้ง] เมื่อเริ่มเทิร์นฝ่ายตรงข้าม สลับใบนี้กับการ์ดแนบใยแมงมุมของตน 1 ใบ หากทำเช่นนั้น ตัวละครที่ใบนี้แนบอยู่หลังสลับได้รับสกัดในเทิร์นนี้",
};

export default {
  "SP01-041": [
    "[Spider-Archenemy] Doctor Octopus", "AUTO [BATTLE ZONE] The enemy Vanguard loses 1 R per attachment on this card.\nTRIG [BATTLE ZONE] When this wins a battle, move 1 enemy BATTLE ZONE character with 4000 Power or less to their BASE. If you do and there is a Machine card on the FIELD, PRUNE that character.",
    "[ศัตรูคู่ปรับ] ด็อกเตอร์ออคโทพุส", "AUTO [สนามรบ] แนวหน้าฝ่ายตรงข้ามเสีย R 1 ต่อการ์ดแนบแต่ละใบของใบนี้\nTRIG [สนามรบ] เมื่อใบนี้ชนะการต่อสู้ ย้ายตัวละครฝ่ายตรงข้ามในสนามรบพลังไม่เกิน 4000 จำนวน 1 ใบไปฐานฝ่ายนั้น หากย้ายแล้วและมีการ์ดเครื่องจักรในสนาม ให้ PRUNE ตัวละครนั้น",
  ],
  "SP01-042": [
    "[Spider-Archenemy] Green Goblin", "ACTI [BATTLE ZONE, once per turn] PRUNE the top card of your deck. If you do, draw 2 and move this from your BATTLE ZONE to the enemy BASE.\nTRIG [FIELD, once per turn] At the start of your turn, if your opponent owns this card, PRUNE the bottom 3 cards of your deck.",
    "[ศัตรูคู่ปรับ] กรีนก็อบลิน", "ACTI [สนามรบ เทิร์นละครั้ง] ให้ PRUNE การ์ดใบบนสุดของเด็คคุณ หากทำเช่นนั้น จั่ว 2 ใบและย้ายใบนี้จากสนามรบคุณไปฐานฝ่ายตรงข้าม\nTRIG [สนาม เทิร์นละครั้ง] เมื่อเริ่มเทิร์นคุณ หากฝ่ายตรงข้ามเป็นเจ้าของใบนี้ ให้ PRUNE การ์ด 3 ใบล่างสุดของเด็คคุณ",
  ],
  "SP01-043": [
    "[Spider-Archenemy] Kingpin", "COUNTER · ACTI [REAR, once per turn] Discard 1 card from hand. If you do, you may put 1 character with “Archenemy” in its name from hand into your BATTLE ZONE.",
    "[ศัตรูคู่ปรับ] คิงพิน", "COUNTER · ACTI [แนวหลัง เทิร์นละครั้ง] ทิ้งการ์ดจากมือ 1 ใบ หากทำเช่นนั้น คุณอาจวางตัวละครที่มีคำว่า “คู่ปรับ” ในชื่อ 1 ใบจากมือลงสนามรบคุณ",
  ],
  "SP01-044": [
    "[Spider-Archenemy] Electro", "TRIG [BATTLE ZONE] When this enters the FIELD, you may turn 1 character with original Lv3 or lower in a BASE face down. If you do, this gets R+3 and +3000 Power this turn.",
    "[ศัตรูคู่ปรับ] อิเล็กโทร", "TRIG [สนามรบ] เมื่อใบนี้เข้าสนาม คุณอาจคว่ำตัวละครในฐาน 1 ใบที่มี Lv เดิมไม่เกิน 3 หากทำเช่นนั้น ใบนี้ได้รับ R+3 และพลัง +3000 ในเทิร์นนี้",
  ],
  "SP01-045": [
    "[Time Control] Loki", "AUTO [BATTLE ZONE] Set the R of all your BATTLE ZONE characters to the number of characters in your BATTLE ZONE with original Power 500.",
    "[ควบคุมเวลา] โลกิ", "AUTO [สนามรบ] เปลี่ยน R ของตัวละครทุกใบในสนามรบคุณให้เท่ากับจำนวนตัวละครในสนามรบคุณที่มีพลังเดิม 500",
  ],
  "SP01-046": [
    "[Chaos Entropy] Scarlet Witch", "UNIQUE.\nTRIG [BATTLE ZONE] When this enters the FIELD, PRUNE 1 enemy BASE character of LvX or lower. If you do, this gets R+X and +X000 Power this turn. X is the number of face-down cards in your BASE.",
    "[เอนโทรปีแห่งความโกลาหล] สการ์เล็ตวิตช์", "UNIQUE.\nTRIG [สนามรบ] เมื่อใบนี้เข้าสนาม ให้ PRUNE ตัวละคร Lv ไม่เกิน X ในฐานฝ่ายตรงข้าม 1 ใบ หากทำเช่นนั้น ใบนี้ได้รับ R+X และพลัง +X000 ในเทิร์นนี้ โดย X คือจำนวนการ์ดคว่ำในฐานคุณ",
  ],
  "SP01-047": [
    "[God of the Symbiotes] Knull", "UNIQUE.\nAUTO [FIELD] This gets R+1 and +1000 Power per attachment on it.\nACTI [HAND] With 4+ Symbiote characters in your RETREAT, place this from hand into your BATTLE ZONE. If you do, attach any number of differently named Symbiote characters from your RETREAT to it.\nCOUNTER · ACTI [BATTLE ZONE, once per turn] This gains the effects of 1 of its attachments this turn.",
    "[เทพแห่งซิมไบโอต] นัลล์", "UNIQUE.\nAUTO [สนาม] ใบนี้ได้รับ R+1 และพลัง +1000 ต่อการ์ดแนบแต่ละใบของใบนี้\nACTI [มือ] หากในกองถอยทัพคุณมีตัวละครซิมไบโอตอย่างน้อย 4 ใบ วางใบนี้จากมือลงสนามรบคุณ หากทำเช่นนั้น แนบตัวละครซิมไบโอตชื่อต่างกันกี่ใบก็ได้จากกองถอยทัพคุณกับใบนี้\nCOUNTER · ACTI [สนามรบ เทิร์นละครั้ง] ใบนี้ได้รับเอฟเฟกต์ของการ์ดแนบ 1 ใบของตนในเทิร์นนี้",
  ],
  "SP01-048": [
    "[Spider Ally] Daredevil", "UNIQUE.\nCOUNTER · ACTI [BASE, once per turn] Retreat 1 Human character on your FIELD. If you do, draw 1.",
    "[สหายแมงมุม] แดร์เดวิล", "UNIQUE.\nCOUNTER · ACTI [ฐาน เทิร์นละครั้ง] ให้ตัวละครมนุษย์ในสนามคุณ 1 ใบถอยทัพ หากทำเช่นนั้น จั่ว 1 ใบ",
  ],
  "SP01-049": [
    "[Spider Ally] Harry Osborn", "ACTI [BATTLE ZONE, once per turn] The player with fewer BATTLE ZONE characters draws 1. If they do, they discard the bottom card of their deck.",
    "[สหายแมงมุม] แฮร์รี่ ออสบอร์น", "ACTI [สนามรบ เทิร์นละครั้ง] ฝ่ายที่มีตัวละครในสนามรบน้อยกว่าจั่ว 1 ใบ หากจั่ว ให้ฝ่ายนั้นทิ้งการ์ดใบล่างสุดของเด็คตน",
  ],
  "SP01-050": [
    "[Spider-Archenemy] Phage", "TRIG [FIELD] When this enters by CALL, you may place 1 Lv3 Human character from the enemy RETREAT into your BATTLE ZONE. If you do, attach this FIELD card to it.\nAUTO [FIELD] Effects of Lv1 cards do not affect the host or any of its attachments.",
    "[ศัตรูคู่ปรับ] เฟจ", "TRIG [สนาม] เมื่อใบนี้เข้าสนามด้วย CALL คุณอาจวางตัวละครมนุษย์ Lv3 จำนวน 1 ใบจากกองถอยทัพฝ่ายตรงข้ามลงสนามรบคุณ หากทำเช่นนั้น แนบใบนี้จากสนามกับตัวละครนั้น\nAUTO [สนาม] ตัวละครที่การ์ดนี้แนบอยู่และการ์ดแนบทั้งหมดของตัวละครนั้นไม่ได้รับผลจากเอฟเฟกต์การ์ด Lv1",
  ],
  "SP01-051": [
    "[Spider-Archenemy] Agony", "AUTO [BATTLE ZONE] This gains Combo if there is an enemy Lv1 character on the FIELD.\nAUTO [BATTLE ZONE] This gains Assault if there is an enemy Lv6 character in the BATTLE ZONE.",
    "[ศัตรูคู่ปรับ] อะโกนี", "AUTO [สนามรบ] หากมีตัวละครฝ่ายตรงข้าม Lv1 ในสนาม ใบนี้ได้รับคอมโบ\nAUTO [สนามรบ] หากมีตัวละครฝ่ายตรงข้าม Lv6 ในสนามรบ ใบนี้ได้รับจู่โจม",
  ],
  "SP01-052": [
    "[Spider-Archenemy] Scream", "AIR STRIKE\nAUTO [BATTLE ZONE] Double each Power reduction applied to this card.",
    "[ศัตรูคู่ปรับ] สครีม", "โจมตีทางอากาศ\nAUTO [สนามรบ] ทุกครั้งที่การ์ดนี้จะถูกลดพลัง ให้เพิ่มจำนวนพลังที่จะเสียเป็นสองเท่า",
  ],
  "SP01-053": [
    "[Spider-Archenemy] Riot", "BLOCK\nTRIG [HAND] When an enemy Human with original Power 3000 or less attacks, you may discard your bottom 3 deck cards. If you do, attach this from hand to the attacker.\nAUTO [FIELD] If the host is Human, it loses 1000 Power per point of its original R.",
    "[ศัตรูคู่ปรับ] ไรออต", "สกัด\nTRIG [มือ] เมื่อตัวละครมนุษย์ฝ่ายตรงข้ามที่มีพลังเดิมไม่เกิน 3000 โจมตี คุณอาจทิ้งการ์ด 3 ใบล่างสุดของเด็คคุณ หากทำเช่นนั้น แนบใบนี้จากมือกับผู้โจมตี\nAUTO [สนาม] หากตัวละครที่การ์ดนี้แนบอยู่เป็นมนุษย์ ตัวละครนั้นเสียพลัง 1000 ต่อทุก 1 หน่วยของ R เดิมของตน",
  ],
  "SP01-054": [
    "[Spider-Archenemy] Lasher", "TRIG [BATTLE ZONE] When an enemy character moves between BASE and BATTLE ZONE, it gets −1000 Power this turn. If that causes it to retreat, PRUNE it.",
    "[ศัตรูคู่ปรับ] แลชเชอร์", "TRIG [สนามรบ] เมื่อตัวละครฝ่ายตรงข้ามย้ายระหว่างฐานกับสนามรบ ตัวละครนั้นได้รับพลัง −1000 ในเทิร์นนี้ หากถอยทัพเพราะเอฟเฟกต์นี้ ให้ PRUNE ตัวละครนั้น",
  ],
  "SP01-055": [
    "[Spider-Archenemy] Vulture", "TRIG [FIELD, once per turn] When this moves between BASE and BATTLE ZONE, you may discard 3 cards from hand. If you do, attach 1 Machine character from your RETREAT to this card.",
    "[ศัตรูคู่ปรับ] วัลเจอร์", "TRIG [สนาม เทิร์นละครั้ง] เมื่อใบนี้ย้ายระหว่างฐานกับสนามรบ คุณอาจทิ้งการ์ดจากมือ 3 ใบ หากทำเช่นนั้น แนบตัวละครเครื่องจักร 1 ใบจากกองถอยทัพคุณกับใบนี้",
  ],
  "SP01-056": [
    "[Spider-Archenemy] Rhino", "TRIG [FIELD, once per turn] When this moves between BASE and BATTLE ZONE, retreat 1 random face-down card from the enemy BASE.",
    "[ศัตรูคู่ปรับ] ไรโน", "TRIG [สนาม เทิร์นละครั้ง] เมื่อใบนี้ย้ายระหว่างฐานกับสนามรบ สุ่มให้การ์ดคว่ำในฐานฝ่ายตรงข้าม 1 ใบถอยทัพ",
  ],
  "SP01-057": [
    "[Pillage] The Hand", "TRIG [HAND] When an enemy Lv2 Human character enters the FIELD, you may discard this from hand. If you do, retreat that character.",
    "[ปล้นสะดม] เดอะแฮนด์", "TRIG [มือ] เมื่อตัวละครมนุษย์ฝ่ายตรงข้าม Lv2 เข้าสนาม คุณอาจทิ้งใบนี้จากมือ หากทำเช่นนั้น ให้ตัวละครนั้นถอยทัพ",
  ],
  "SP01-058": [
    "[Spider-Archenemy] Tombstone", "ACTI [VANGUARD, once per turn] If there are enemy Flank characters, discard the bottom X cards of each deck. If you do, this gets R+X this turn. X is the number of enemy Flank characters.",
    "[ศัตรูคู่ปรับ] ทูมสโตน", "ACTI [แนวหน้า เทิร์นละครั้ง] หากฝ่ายตรงข้ามมีตัวละครที่ปีก ทิ้งการ์ด X ใบล่างสุดของเด็คทั้งสองฝ่าย หากทำเช่นนั้น ใบนี้ได้รับ R+X ในเทิร์นนี้ โดย X คือจำนวนตัวละครที่ปีกของฝ่ายตรงข้าม",
  ],
  "SP01-059": [
    "[Genetic Backlash] Man-Spider", "ACTI [HAND] Attach this from hand to 1 Human character on the FIELD. If you do, that character gets +1000 Power this turn.\nTRIG [BATTLE ZONE] At the end of your turn, if the host did not attack this turn, PRUNE it.",
    "[พันธุกรรมย้อนกลับ] มนุษย์แมงมุม", "ACTI [มือ] แนบใบนี้จากมือกับตัวละครมนุษย์ในสนาม 1 ใบ หากทำเช่นนั้น ตัวละครนั้นได้รับพลัง +1000 ในเทิร์นนี้\nTRIG [สนามรบ] เมื่อจบเทิร์นคุณ หากตัวละครที่การ์ดนี้แนบอยู่ไม่ได้โจมตีในเทิร์นนี้ ให้ PRUNE ตัวละครนั้น",
  ],
  "SP01-060": [
    "[Spider-Archenemy] Lizard", "TRIG [FIELD, once per turn] When this moves between BASE and BATTLE ZONE, reveal 1 face-down card in your BASE. If you do, place 1 character of the same Lv from your RETREAT face down in your BASE.",
    "[ศัตรูคู่ปรับ] ลิซาร์ด", "TRIG [สนาม เทิร์นละครั้ง] เมื่อใบนี้ย้ายระหว่างฐานกับสนามรบ เปิดเผยการ์ดคว่ำในฐานคุณ 1 ใบ หากทำเช่นนั้น วางตัวละครที่มี Lv เท่ากัน 1 ใบจากกองถอยทัพคุณคว่ำในฐานคุณ",
  ],
  "SP01-061": [
    "[Spider-Archenemy] Mister Negative", "ACTI [HAND] During your turn, if you have not made a CALL and the number of characters in your BASE equals its face-down card count, place this from hand on your Flank. If you do, flip every card in your BASE.\nTRIG [BATTLE ZONE] When this enters the FIELD, you cannot retreat Lv5+ characters for a CALL this turn.",
    "[ศัตรูคู่ปรับ] มิสเตอร์เนกาทีฟ", "ACTI [มือ] ในเทิร์นคุณ หากยังไม่ได้ CALL และในฐานคุณมีตัวละครเท่ากับจำนวนการ์ดคว่ำ วางใบนี้จากมือลงปีกของคุณ หากทำเช่นนั้น พลิกการ์ดทุกใบในฐานคุณ\nTRIG [สนามรบ] เมื่อใบนี้เข้าสนาม ในเทิร์นนี้คุณห้ามใช้ตัวละคร Lv5 ขึ้นไปถอยทัพเพื่อ CALL",
  ],
  "SP01-062": [
    "[King of Hell] Mephisto", "UNIQUE.\nACTI [BASE, once per turn] PRUNE 1 Human character in hand. If you do, draw 1 and you may place 1 character without effects and with the same Lv as the pruned character from hand into your BATTLE ZONE.",
    "[ราชาแห่งนรก] เมฟิสโต", "UNIQUE.\nACTI [ฐาน เทิร์นละครั้ง] ให้ PRUNE ตัวละครมนุษย์ในมือ 1 ใบ หากทำเช่นนั้น จั่ว 1 ใบและคุณอาจวางตัวละครที่ไม่มีเอฟเฟกต์และมี Lv เท่ากับตัวละครมนุษย์ใบนั้น 1 ใบจากมือลงสนามรบคุณ",
  ],
  "SP01-063": [
    "[Spider Companion] Black Cat", "UNIQUE.\nTRIG [HAND] When your Web character enters the FIELD, you may place this from hand onto your FIELD.\nTRIG [FIELD] When this enters the FIELD, put 1 random card from your opponent’s hand face down into their BASE.",
    "[คู่หูแมงมุม] แบล็คแคท", "UNIQUE.\nTRIG [มือ] เมื่อตัวละครใยแมงมุมของคุณเข้าสนาม คุณอาจวางใบนี้จากมือลงสนามคุณ\nTRIG [สนาม] เมื่อใบนี้เข้าสนาม สุ่มการ์ดบนมือฝ่ายตรงข้าม 1 ใบวางคว่ำในฐานฝ่ายนั้น",
  ],
  "SP01-064": [
    "[Dual Destiny] Scarlet Spider", swapEffects.en,
    "[สองชะตา] สการ์เล็ตสไปเดอร์", swapEffects.th,
  ],
  "SP01-065": [
    "[Resonant Destiny] Spider-Man", swapEffects.en,
    "[ชะตาสะท้อน] สไปเดอร์แมน", swapEffects.th,
  ],
  "SP01-066": [
    "[Multiverse Repair] Doctor Strange", "UNIQUE.\nACTI [BATTLE ZONE, once per turn] Discard 1 card from hand. If you do, put 1 Multiverse character from your Void into your BATTLE ZONE. If it is Lv4 or higher, discard 1 more from hand.",
    "[ซ่อมพหุจักรวาล] ด็อกเตอร์สเตรนจ์", "UNIQUE.\nACTI [สนามรบ เทิร์นละครั้ง] ทิ้งการ์ดจากมือ 1 ใบ หากทำเช่นนั้น วางตัวละครพหุจักรวาล 1 ใบจากวอยด์คุณลงสนามรบคุณ หากมี Lv4 ขึ้นไป ทิ้งการ์ดจากมืออีก 1 ใบ",
  ],
  "SP01-067": [
    "[Spider Ally] Anti-Venom", "AUTO [FIELD] The host loses its effects.\nTRIG [BATTLE ZONE] When this enters by CALL, you may attach it from the BATTLE ZONE to 1 character on the FIELD.",
    "[สหายแมงมุม] แอนตี้เวน่อม", "AUTO [สนาม] ตัวละครที่การ์ดนี้แนบอยู่สูญเสียเอฟเฟกต์\nTRIG [สนามรบ] เมื่อใบนี้เข้าสนามด้วย CALL คุณอาจแนบใบนี้จากสนามรบกับตัวละครในสนาม 1 ใบ",
  ],
  "SP01-068": [
    "[Inherited Responsibility] Superior Spider-Man", "TRIG [RETREAT] When defeated and sent from the BATTLE ZONE to RETREAT, attach this from RETREAT to 1 enemy BATTLE ZONE character.\nTRIG [BATTLE ZONE] When attached to a character here with 4000 Power or less, that character moves once between BATTLE ZONE and BASE. If it moves and another Machine card is on the FIELD, turn that character face down.",
    "[สืบทอดหน้าที่] ซูพีเรียร์สไปเดอร์แมน", "TRIG [กองถอยทัพ] เมื่อใบนี้แพ้และเข้ากองถอยทัพจากสนามรบ แนบใบนี้จากกองถอยทัพกับตัวละครฝ่ายตรงข้ามในสนามรบ 1 ใบ\nTRIG [สนามรบ] เมื่อแนบกับตัวละครในสนามรบที่มีพลังไม่เกิน 4000 ให้ตัวละครนั้นย้ายระหว่างสนามรบกับฐาน 1 ครั้ง หากย้ายแล้วและมีการ์ดเครื่องจักรใบอื่นในสนาม ให้คว่ำตัวละครนั้น",
  ],
  "SP01-069": [
    "[Spider Companion] Mary Jane Watson", "COUNTER · ACTI [BASE, once per turn] Give 1 Web character on your FIELD R+1 and +500 Power this turn. If you do, turn this card face down.",
    "[คู่หูแมงมุม] แมรี่ เจน วัตสัน", "COUNTER · ACTI [ฐาน เทิร์นละครั้ง] ตัวละครใยแมงมุมในสนามคุณ 1 ใบได้รับ R+1 และพลัง +500 ในเทิร์นนี้ หากทำเช่นนั้น คว่ำใบนี้",
  ],
  "SP01-070": [
    "[Multiverse Sense] Silk", "TRIG [FIELD] When attached to a character on the FIELD, discard your top 3 deck cards.\nTRIG [FIELD] When your Web character enters the Void, you may PRUNE this from the FIELD. If you do, place that character into your BATTLE ZONE. If it is Lv4 or higher, discard 1 more card from hand.",
    "[สัมผัสพหุจักรวาล] ซิลก์", "TRIG [สนาม] เมื่อแนบกับตัวละครในสนาม ทิ้งการ์ด 3 ใบบนสุดของเด็คคุณ\nTRIG [สนาม] เมื่อตัวละครใยแมงมุมของคุณเข้าวอยด์ คุณอาจ PRUNE ใบนี้จากสนาม หากทำเช่นนั้น วางตัวละครนั้นลงสนามรบคุณ หากมี Lv4 ขึ้นไป ทิ้งการ์ดจากมือเพิ่ม 1 ใบ",
  ],
  "SP01-071": [
    "[Spider-Archenemy] Venom 2099", "UNIQUE.\nTRIG [BATTLE ZONE] When an enemy effect lowers the host’s Power, 1 enemy character on the FIELD loses Power equal to the host’s Power this turn.\nCOUNTER · ACTI [HAND] Attach this from hand to 1 Human character on your FIELD. If you do, 1 enemy BATTLE ZONE character gets Lv−3 this turn.",
    "[ศัตรูคู่ปรับ] เวน่อม 2099", "UNIQUE.\nTRIG [สนามรบ] เมื่อเอฟเฟกต์ฝ่ายตรงข้ามลดพลังตัวละครที่การ์ดนี้แนบอยู่ ตัวละครในสนามฝ่ายตรงข้าม 1 ใบเสียพลังเท่ากับพลังของตัวละครที่การ์ดนี้แนบอยู่ในเทิร์นนี้\nCOUNTER · ACTI [มือ] แนบใบนี้จากมือกับตัวละครมนุษย์ในสนามคุณ 1 ใบ หากทำเช่นนั้น ตัวละครฝ่ายตรงข้ามในสนามรบ 1 ใบได้รับ Lv−3 ในเทิร์นนี้",
  ],
  "SP01-072": [
    "[The Biggest Hater] J. Jonah Jameson", "ACTI [BATTLE ZONE, once per turn] Move 1 character from your BATTLE ZONE to your BASE once if it has the Web trait or “Archenemy” in its name. If you do, draw 1 card.",
    "[นักวิจารณ์อันดับหนึ่ง] เจ. โจนาห์ เจมสัน", "ACTI [สนามรบ เทิร์นละครั้ง] ย้ายตัวละครของคุณ 1 ใบที่มีคุณลักษณะใยแมงมุมหรือมีคำว่า “คู่ปรับ” ในชื่อ จากสนามรบไปฐานของคุณ 1 ครั้ง หากทำเช่นนั้น ให้จั่ว 1 ใบ",
  ],
  "SP01-073": [
    "[Spider-Archenemy] Scorpion", "AUTO [BATTLE ZONE] If the enemy BATTLE ZONE has a Web character, this gets −3000 Power.",
    "[ศัตรูคู่ปรับ] สกอร์เปียน", "AUTO [สนามรบ] หากสนามรบฝ่ายตรงข้ามมีตัวละครใยแมงมุม ใบนี้ได้รับพลัง −3000",
  ],
  "SP01-074": [
    "[Endgame Snap] Spider-Man", "TRIG [FIELD] When attached to a character on the FIELD, discard your top 2 deck cards.\nACTI [BATTLE ZONE, once per turn] Discard 1 Web character from hand. If you do, retreat 1 random face-down card in the enemy BASE.",
    "[ดีดนิ้วอวสาน] สไปเดอร์แมน", "TRIG [สนาม] เมื่อแนบกับตัวละครในสนาม ทิ้งการ์ด 2 ใบบนสุดของเด็คคุณ\nACTI [สนามรบ เทิร์นละครั้ง] ทิ้งตัวละครใยแมงมุมจากมือ 1 ใบ หากทำเช่นนั้น สุ่มให้การ์ดคว่ำในฐานฝ่ายตรงข้าม 1 ใบถอยทัพ",
  ],
  "SP01-075": [
    "[Spider-Archenemy] Jackal", "ACTI [REAR, once per turn] PRUNE 1 Human character in hand. If you do, you may put 1 character with the same name from your hand or RETREAT onto your FIELD.",
    "[ศัตรูคู่ปรับ] แจ็กคัล", "ACTI [แนวหลัง เทิร์นละครั้ง] ให้ PRUNE ตัวละครมนุษย์ในมือ 1 ใบ หากทำเช่นนั้น คุณอาจวางตัวละครชื่อเดียวกัน 1 ใบจากมือหรือกองถอยทัพคุณลงสนามคุณ",
  ],
  "SP01-076": [
    "[Spider-Archenemy] Morbius", "ACTI [RETREAT] Retreat 1 Human card from your BATTLE ZONE. If you do, put this from RETREAT into your BATTLE ZONE.\nTRIG [BATTLE ZONE] When this is attacked, the enemy attacker gains Assault this turn.",
    "[ศัตรูคู่ปรับ] มอร์เบียส", "ACTI [กองถอยทัพ] ให้การ์ดมนุษย์ในสนามรบคุณ 1 ใบถอยทัพ หากทำเช่นนั้น วางใบนี้จากกองถอยทัพลงสนามรบคุณ\nTRIG [สนามรบ] เมื่อใบนี้ถูกโจมตี ผู้โจมตีฝ่ายตรงข้ามได้รับจู่โจมในเทิร์นนี้",
  ],
  "SP01-077": [
    "[Multiverse Reversal] Spider-Punk", "AUTO [FIELD] The host can attack only the enemy Vanguard slot or its character.\nCOUNTER · ACTI [HAND] Discard this from hand. If you do, either PRUNE all Web characters from your RETREAT or move all Web characters from your Void into your RETREAT.",
    "[พลิกพหุจักรวาล] สไปเดอร์พังก์", "AUTO [สนาม] ตัวละครที่การ์ดนี้แนบอยู่โจมตีได้เฉพาะช่องแนวหน้าฝ่ายตรงข้ามหรือตัวละครในช่องนั้น\nCOUNTER · ACTI [มือ] ทิ้งใบนี้จากมือ หากทำเช่นนั้น เลือก PRUNE ตัวละครใยแมงมุมทั้งหมดจากกองถอยทัพคุณ หรือย้ายตัวละครใยแมงมุมทั้งหมดจากวอยด์คุณเข้ากองถอยทัพคุณ",
  ],
  "SP01-078": [
    "[Safe Haven] Aunt May", "ACTI [BASE, once per turn] Place 1 Web character from your RETREAT face down into your BASE. If you do, turn this card face down.",
    "[ที่พักใจ] ป้าเมย์", "ACTI [ฐาน เทิร์นละครั้ง] วางตัวละครใยแมงมุม 1 ใบจากกองถอยทัพคุณคว่ำในฐานคุณ หากทำเช่นนั้น คว่ำใบนี้",
  ],
  "SP01-079": [
    "[Spider Companion] Gwen Stacy", "AUTO [FIELD] If the host is Lv3 or lower, you cannot retreat it for a CALL.\nTRIG [Void] When this enters the Void, 1 enemy BATTLE ZONE character gets −1000 Power this turn.",
    "[คู่หูแมงมุม] เกวน สเตซี", "AUTO [สนาม] หากตัวละครที่การ์ดนี้แนบอยู่มี Lv ไม่เกิน 3 คุณห้ามใช้ตัวละครนั้นถอยทัพเพื่อ CALL\nTRIG [วอยด์] เมื่อใบนี้เข้าวอยด์ ตัวละครฝ่ายตรงข้ามในสนามรบ 1 ใบได้รับพลัง −1000 ในเทิร์นนี้",
  ],
  "SP01-080": [
    "[Spider-Archenemy] Shocker", "TRIG [BATTLE ZONE] When this enters by CALL, you may move 1 enemy Lv3 or lower BATTLE ZONE character into their BASE.\nTRIG [BASE] When this enters by CALL, you may move 1 enemy Lv3 or lower BASE character into their BATTLE ZONE.",
    "[ศัตรูคู่ปรับ] ช็อกเกอร์", "TRIG [สนามรบ] เมื่อใบนี้เข้าสนามด้วย CALL คุณอาจย้ายตัวละครฝ่ายตรงข้าม Lv ไม่เกิน 3 ในสนามรบ 1 ใบไปฐานฝ่ายนั้น\nTRIG [ฐาน] เมื่อใบนี้เข้าสนามด้วย CALL คุณอาจย้ายตัวละครฝ่ายตรงข้าม Lv ไม่เกิน 3 ในฐาน 1 ใบไปสนามรบฝ่ายนั้น",
  ],
} satisfies Record<string, [string, string, string, string]>;
