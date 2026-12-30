import {describe,expect,it} from "vitest";
import {navigation} from "../components/admin/navigation";
import {gap,pct,queryFor} from "../components/admin/studyView";

describe("admin navigation & reporting",()=>{
  const t=(english:string)=>english;
  it("cuts the route list to the same five staff boundaries",()=>{
    const paths=(role:Parameters<typeof navigation>[0])=>navigation(role,t).map(p=>p.path);
    expect(paths("owner")).toContain("rewards");
    expect(paths("owner")).toContain("cards/prints");
    expect(paths("support")).toEqual(["","players/accounts"]);
    expect(paths("effects")).toEqual(["","cards/effects"]);
    expect(paths("operations")).toEqual(["","operations/global","operations/cards","seasons","site/notice","site/broadcast","system/health","system/audit"]);
    expect(paths("referee")).toEqual(["","matches/archive","players/ranked","tournaments","issues"]);
    expect(new Set(paths("owner")).size).toBe(paths("owner").length);
  });
  it("keeps paging on return and hides comparisons with incomplete denominators",()=>{
    expect(queryFor(new URLSearchParams("page=3&deck=web-void&tab=evidence"),{tab:""})).toBe("page=3&deck=web-void");
    expect(pct(0)).toBe("0.0%");
    expect(pct(null)).toBe("—");
    const rate=(n:number|null)=>({rate:n,n:30,wins:0,interval:null});
    const sample={no:"SD03-007",seen:rate(0),unseen:rate(null),carried:rate(null),idle:0,unknown:0,participants:1,placed:1,presented:1,observed:1,tracked:1};
    expect(gap(sample)).toBe("—");
    expect(gap({...sample,unseen:rate(.1)})).toBe("-10.0 pp");
  });
});
