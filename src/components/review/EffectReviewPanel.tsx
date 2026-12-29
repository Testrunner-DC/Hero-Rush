import { useEffect, useMemo, useState } from "react";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { loadCardCatalogResource } from "../../features/cards/cardCatalogResource";
import type { AdminOverview } from "../../transport/http/adminApi";
import { CardRulings } from "../CardRulings";
import { impact, indexEffects, matches, type Indexed } from "./effectIndex";
import ReviewDraft from "./ReviewDraft";

const input = "min-w-0 rounded border border-slate-300 bg-white p-2";
const glossary: Record<string,string> = {
  "explicit-runtime-guard": "按卡文及局面校验", "flow-and-source-zone": "流程与所在区域",
  "embedded-in-resolution": "按卡文在结算中处理", "none-or-embedded": "无独立选取步骤",
  "explicit:controller": "控制方选择", "explicit:opponent": "对手选择",
  "turn-once-usage": "每回合一次（次数限制）", "operation-defined": "依各项操作及卡文",
};
const explain = (key?: string) => key ? glossary[key] ?? key : "未单独声明";

export default function EffectReviewPanel({ overview }: { overview: AdminOverview }) {
  const [db, setDb] = useState<CardDatabase>();
  const [failed, setFailed] = useState(false);
  const [query, search] = useState("");
  const [timing, when] = useState("");
  const [kind, atom] = useState("");
  const [page, go] = useState(0);
  const [selected, select] = useState("");
  const { effects } = overview;
  useEffect(() => {
    let active = true;
    loadCardCatalogResource().then(value => { if (active) setDb(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  const index = useMemo(() => indexEffects(effects, db?.cards ?? []), [effects, db]);
  const results = index.filter(row => matches(row, query, timing, kind));
  const visible = results.slice(page * 30, page * 30 + 30);
  const row = visible.find(item => item.card.card_no === selected) ?? visible[0];
  const labels = new Map(effects.atoms.map(info => [info.kind, info.label]));
  const reset = () => { go(0); select(""); };
  return <section className="rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-4 text-xs">
    <h2 className="text-base font-bold">单卡效果与审核</h2>
    <p className="my-2 text-slate-600">规则 {overview.service.rulesetVersion} · {effects.implementedCards.length} 个准入实现 · {effects.registeredEffects.length} 个可执行效果。原子来自合法用例实测，不代表已覆盖全部分支。</p>
    {!db ? (failed ? "卡表读取失败，请重新打开后台。" : "正在读取卡表…") : <>
      <div className="grid gap-2 md:grid-cols-3">
        <input className={input} aria-label="卡号或关键词" placeholder="输入卡号、卡名、特性或关键词" value={query} onChange={e => { search(e.target.value); reset(); }}/>
        <select className={input} aria-label="效果时机" value={timing} onChange={e => { when(e.target.value); reset(); }}>
          <option value="">全部时机</option>
          {[...new Set(index.flatMap(item => item.timing))].sort().map(value => <option key={value}>{value}</option>)}
        </select>
        <select className={input} aria-label="原子操作" value={kind} onChange={e => { atom(e.target.value); reset(); }}>
          <option value="">全部实测原子</option>
          {[...new Set(index.flatMap(item => item.atoms))].sort().map(value => <option key={value} value={value}>{labels.get(value) ?? value}</option>)}
        </select>
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-[18rem_1fr]">
        <div>
          <div className="mb-2 flex justify-between">
            <button disabled={!page} onClick={() => go(page - 1)}>上一页</button>
            {results.length} 张 · {page + 1}/{Math.max(1, Math.ceil(results.length / 30))}
            <button disabled={(page + 1) * 30 >= results.length} onClick={() => go(page + 1)}>下一页</button>
          </div>
          <div className="max-h-96 overflow-y-auto" key={page}>
            {visible.map(item => <button className="block w-full rounded p-2 text-left hover:bg-stone-100 aria-pressed:bg-red-50 aria-pressed:text-red-800"
              key={item.card.card_no} aria-pressed={item === row} onClick={() => select(item.card.card_no)}>
              {item.card.card_no}　{item.card.name}
            </button>)}
          </div>
        </div>
        {row ? <EffectDetail key={row.card.card_no} {...{overview,row,index,labels}}/> : <p>没有符合条件的卡牌。</p>}
      </div>
    </>}
  </section>;
}

function EffectDetail({ overview, row, index, labels }: {
  overview: AdminOverview; row: Indexed; index: Indexed[]; labels: Map<string,string>;
}) {
  const { card, entry, details } = row;
  const { shared, related, tests } = impact(index, row);
  return <article className="min-w-0 space-y-2 break-words leading-relaxed">
    <h3 className="text-sm font-bold">{card.card_no} · {card.name} · {card.cost_name || card.card_type_name}</h3>
    <p className="whitespace-pre-line">{card.effect || "无卡面效果"}</p>
    <CardRulings cardNo={card.card_no}/>
    <p>规则依据：{entry?.ruleRefs.join("、") || "无单卡映射"} · 共用实现：{shared.map(r => r.card.card_no).join("、")}</p>
    {details.map(({def, kinds, timing}) => {
      const spec = def.semanticContract;
      return <div className="rounded bg-stone-100 p-2" key={def.effectId}>
        <b>{def.label}</b> · {timing.join(" / ")} · {def.sourceZones?.join(" / ")}
        <p>费用：{explain(spec?.cost)}　条件：{explain(spec?.condition)}</p>
        <p>目标：{explain(spec?.target)}　期限：{explain(spec?.duration)}</p>
        <p>实测：{kinds.map(k => labels.get(k) ?? k).join("、") || "无样本"}</p>
      </div>;
    })}
    <p>实现：{entry?.effectIds.join("、") || "通用流程"} · 关联测试：{entry?.tests.join("、") || "无单卡测试登记"}</p>
    <details><summary className="cursor-pointer">同原子回归候选 · {related.length} 张（非必然受影响）</summary>
      {related.map(r => r.card.card_no).join("、")}<p>{tests.join("、")}</p>
    </details>
    {entry && <ReviewDraft {...{overview,row}}/>}
  </article>;
}
