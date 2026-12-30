import type {SeasonWindow} from "@hero-rush/protocol";

const beijing=(iso:string)=>new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,16);
export const displayTime=(iso:string|null)=>iso?beijing(iso).replace("T"," "):"不设截止";
const instant=(value:string)=>value?new Date(value+":00+08:00").toISOString():"";

export default function SeasonTiming({value,change,next,scheduled}:{
  value:SeasonWindow;change:(window:SeasonWindow)=>void;next:boolean;scheduled:boolean;
}){
  return <fieldset disabled={scheduled} className="min-w-0">
    <legend>赛季时间 · 北京时间</legend>
    <div className="adm-actions">
      <label>开始时间<input type="datetime-local" min="2000-01-02T00:00" max="2099-12-31T23:59" required readOnly={!next}
        value={value.startsAt?beijing(value.startsAt):""} onChange={e=>change({...value,startsAt:instant(e.target.value)})}/></label>
      <label>结束时间<input type="datetime-local" min="2000-01-02T00:00" max="2099-12-31T23:59" required disabled={value.endsAt===null}
        value={value.endsAt?beijing(value.endsAt):""} onChange={e=>change({...value,endsAt:instant(e.target.value)})}/></label>
      <label><input type="checkbox" checked={value.endsAt===null} onChange={e=>change({...value,endsAt:e.target.checked?null:""})}/> 不设置结束时间</label>
    </div>
    {!next&&<small>{scheduled?"已预约切季，修改时间前请先撤销预约。":"本季开始时间固定，可调整结束时间或不设截止。"}</small>}
  </fieldset>;
}
