export type TournamentNotice = {
  id:string;
  eventId:string;
  title:string;
  at:number;
  kind:"checkIn"|"ready"|"withdrawn"|"missed"|"pairing"|"waiting"|"bye"|"opponentLeft"|"started"|"paused"|"resumed"|
    "appeal"|"ruling"|"review"|"result"|"closed";
  round?:number;
  table?:number;
  opponent?:string;
  place?:number;
  read:boolean;
};
