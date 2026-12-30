export interface Outcome { n:number; wins:number; rate:number|null; interval:[number,number]|null }
export interface CardLine {
  no:string; carried:Outcome; seen:Outcome; unseen:Outcome; unknown:number; idle:number;
  placed:number; presented:number; observed:number; tracked:number; participants:number;
}
export interface StudyGroup extends Outcome { key:string; games:number }
export interface StudyDetail {
  line:CardLine;
  usage:{key:string;seats:number;count:number;firstTurn:number}[];
  copies:StudyGroup[]; decks:StudyGroup[]; pairs:StudyGroup[]; partners:StudyGroup[]; history:StudyGroup[];
  evidence:{status:string;reason:string;n:number;matchId?:string;seat?:number;point?:[number,number]}[];
  evidenceTotal:number;
}
export interface StudyReport {
  appliedScope:Record<string,string>; asOf:string; versions:string[]; truncated:boolean;
  excluded:Record<string,number>; scanned:number; threshold:number; snapshot:string;
  archetypes:Record<string,{zh:string;en:string;th:string}>;
  games:number; participants:number; seats:number; first:Outcome; second:Outcome;
  waitMs:number|null; waits:number; disconnected:number; monitored:number;
  turns:number|null; endings:Record<string,number>; tracked:number;
  groups:StudyGroup[]; pairs:StudyGroup[]; rows:CardLine[]; total:number; detail?:StudyDetail;
}
export interface RewardInspection {
  balance:number; earned:number; inconsistent:boolean;
  tasks:{id:string;slot:string;current:number;credited:number}[];
  history:{id:string;slot:string;delta:number;at:number;balance:number}[];
}
