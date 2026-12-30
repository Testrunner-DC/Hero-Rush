import type {CardLine,Outcome,StudyReport} from "@hero-rush/protocol";
import type {Translate} from "../../i18n/locale";

export function pct(n:number|null){return n==null||!Number.isFinite(n)?"—":(n*100).toFixed(1)+"%";}
export function gap(r:CardLine){
  return r.seen.rate===null||r.unseen.rate===null?"—":((r.seen.rate-r.unseen.rate)*100).toFixed(1)+" pp";
}
export function ci(o:Outcome){return o.interval?.map(pct).join(" – ")??"—";}
export const tally=(o:Outcome)=>pct(o.rate)+" · "+o.wins+"/"+o.n;
export function queryFor(params:URLSearchParams,changes:Record<string,string>){
  const q=new URLSearchParams(params);
  for(const [k,v] of Object.entries(changes))if(v)q.set(k,v);else q.delete(k);
  return q.toString();
}
export function downloadStudy(report:StudyReport,name:(no:string)=>string,source:string){
  const {appliedScope:s}=report;
  const header=["source","mode","fromUTC","untilUTC","version","seat","deck","mirror","snapshot","truncated","threshold","eligibleSeats",
    "number","name","carried","won","carryRate","winRate","inHand","inHandWins","inHandRate","notInHand","notInHandWins","notInHandRate","gap","unknown","unstarted","coverage","placed","presented","observed"];
  const rows=report.rows.map(r=>[source,s.mode,s.from,s.to,s.version,s.seat,s.deck,s.mirror,report.snapshot,report.truncated,report.threshold,report.seats,
    r.no,name(r.no),r.carried.n,r.carried.wins,pct(r.carried.n/report.seats),pct(r.carried.rate),r.seen.n,r.seen.wins,pct(r.seen.rate),
    r.unseen.n,r.unseen.wins,pct(r.unseen.rate),gap(r),r.unknown,r.idle,pct((r.seen.n+r.unseen.n)/r.carried.n),r.placed,r.presented,r.observed]);
  const quote=(v:unknown)=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const text=[header,...rows].map(row=>row.map(quote).join(",")).join("\r\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\ufeff",text],{type:"text/csv;charset=utf-8"}));
  a.download="HRA-"+s.mode+"-"+s.from+(report.truncated?"-sample":"")+".csv";
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
export function terms(t:Translate):Record<string,string>{
  return {
    kept:t("Kept","起手保留","เก็บไว้"),returned:t("Returned","调度换走","เปลี่ยนออก"),replacement:t("Replaced","调度换入","เปลี่ยนเข้า"),
    draw:t("Turn draw","回合抽牌","จั่วต้นเทิร์น"),effectDraw:t("Effect draw","效果抽牌","จั่วด้วยเอฟเฟกต์"),deployDraw:t("Deployment draw","部署抽牌","จั่วเมื่อวางฐาน"),
    toHand:t("To hand","移入手牌","เข้ามือ"),placed:t("Entry","正面进场","เข้าสนาม"),summon:t("Summon","号召","เรียก"),
    deploy:t("Deploy","基地部署","วางฐาน"),faceDown:t("Placed face down","效果盖放","วางคว่ำ"),cover:t("Covered","盖伏","คว่ำ"),flip:t("Flipped","翻开","พลิก"),
    attack:t("Attack","攻击","โจมตี"),move:t("Move","通常战基移动","ย้ายฐาน"),effectMove:t("Effect move","效果战基移动","ย้ายด้วยเอฟเฟกต์"),
    retreat:t("Retreat","撤退","ถอย"),banish:t("Banish","裁剪","นำออก"),discard:t("Discard","舍弃","ทิ้ง"),
    attach:t("Attach","结附","แนบ"),detach:t("Detach","解除结附","ปลด"),foreign:t("Controlled","外来控制","ควบคุม"),
    presented:t("Shown","效果展示","แสดง"),effect:t("Effect","效果","เอฟเฟกต์"),action:t("Activated","主动","ใช้งาน"),response:t("Response","应对","ตอบโต้"),trigger:t("Trigger","触发","ทริกเกอร์"),
    accept:t("Accepted","选择发动","ยืนยัน"),skip:t("Skipped","跳过","ข้าม"),complete:t("Complete","完整结算","สำเร็จ"),partial:t("Partial","部分结算","บางส่วน"),failed:t("Failed","未成功","ไม่สำเร็จ"),
    unknown:t("Unknown","未知","ไม่ทราบ"),idle:t("Not started","未开打","ยังไม่เริ่ม"),seen:t("In hand","已上手","ขึ้นมือ"),unseen:t("Never in hand","确认未上手","ไม่ขึ้นมือ"),
    first:t("First","先手","เริ่มก่อน"),second:t("Second","后手","เริ่มหลัง"),surrender:t("Surrender","认输","ยอมแพ้"),game_rule:t("Rules","规则胜负","ตามกฎ"),
    ranked:t("Ranked","排位","จัดอันดับ"),casual:t("Casual","休闲","ทั่วไป"),private:t("Private","好友房","ส่วนตัว"),tournament:t("Tournament","赛事","การแข่งขัน"),
    action_timeout:t("Action timeout","行动超时","หมดเวลา"),disconnect_timeout:t("Disconnected","断线超时","ขาดการเชื่อมต่อ"),recovery_timeout:t("Recovery timeout","恢复超时","หมดเวลากู้คืน"),
    copy:t("Copied from","复制自","คัดลอกจาก"),otherMode:t("Other mode","其他模式","โหมดอื่น"),
    review:t("Review","复核排除","ตรวจสอบ"),deck:t("Invalid deck","构筑缺失","เด็คไม่ครบ"),version:t("Other versions","其他版本","เวอร์ชันอื่น"),mirror:t("Mirror","镜像","เด็คเหมือนกัน")
  };
}
