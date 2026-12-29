import type {Translate} from "./locale";
const goals:Record<string,[string,string]>={
 login:["Daily login","เข้าสู่ระบบประจำวัน"],
 contact:["Complete matches","เล่นจนจบเกม"],attack:["Declare attacks","ประกาศโจมตี"],summon:["Summon characters","เรียกตัวละคร"],
 base:["Deploy to base","วางการ์ดในฐาน"],move:["Move between base and battlefield","ย้ายระหว่างฐานกับสนามรบ"],
 skill:["Activate card effects","เปิดใช้เอฟเฟกต์การ์ด"],light:["Summon characters of original Lv2 or less","เรียกตัวละครเลเวลเดิมไม่เกิน 2"],
 heavy:["Summon characters of original Lv4 or more","เรียกตัวละครเลเวลเดิม 4 ขึ้นไป"],
 ranged:["Attack with original range R2 or more","โจมตีด้วยตัวละครระยะเดิม R2 ขึ้นไป"],
 close:["Attack with original range R1","โจมตีด้วยตัวละครระยะเดิม R1"],
 squad:["Summon distinct character cards","เรียกการ์ดตัวละครที่ต่างกัน"],relay:["Attack with distinct character cards","โจมตีด้วยการ์ดตัวละครที่ต่างกัน"],
 warm:["Summon red, yellow or orange characters","เรียกตัวละครสีแดง เหลือง หรือส้ม"],
 cool:["Summon blue, green or purple characters","เรียกตัวละครสีน้ำเงิน เขียว หรือม่วง"],
 earth:["Summon Avengers or S.H.I.E.L.D. characters","เรียกตัวละครอเวนเจอร์สหรือชีลด์"],
 tech:["Summon Machine or Wakandan characters","เรียกตัวละครเครื่องจักรหรือวากานดา"],
 myth:["Summon Asgardians or Mutants","เรียกตัวละครแอสการ์ดหรือมิวแทนต์"],
 setup:["Deploy and attack in the same game","วางการ์ดในฐานและโจมตีในเกมเดียวกัน"],
 days:["Finish matches on different days","เล่นจนจบเกมในวันที่ต่างกัน"],rivals:["Face different opponents","พบคู่แข่งต่างคนกัน"],
 initiative:["Summon and attack in the same game","เรียกตัวละครและโจมตีในเกมเดียวกัน"],
 build:["Deploy and summon in the same game","วางการ์ดในฐานและเรียกตัวละครในเกมเดียวกัน"],
};
const aliases:Record<string,string>={journey:"contact",assault:"attack",support:"base",adapt:"move",powers:"skill",
 lineup:"squad",veteran:"heavy",distance:"ranged",allies:"earth",speed:"light"};
export function missionName(t:Translate,{id,title}:{id:string;title:string}){
 const pair=goals[aliases[id]??id];
 return pair?t(pair[0],title,pair[1]):title;
}
