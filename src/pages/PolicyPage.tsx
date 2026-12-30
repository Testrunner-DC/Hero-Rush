import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import { policyText } from "./policyText";
import "./policy.css";

export default function PolicyPage({page}:{page:"terms"|"privacy"}) {
  const { t } = useLocale();
  const { title, summary, sections } = policyText(page,t);
  const feedback = <Link className="hra-policy-contact" to="#feedback" replace preventScrollReset aria-haspopup="dialog">
    {t("Site feedback", "站内反馈", "ส่งความคิดเห็นเกี่ยวกับเว็บไซต์")}
  </Link>;
  return <div className="hra-policy">
    <article>
      <header>
        <Link to="/">← HeroRushArena</Link>
        <h1>{title}</h1>
        <time dateTime="2026-12-30">{t("Last updated","最后更新","ปรับปรุงล่าสุด")} · 2026-12-30</time>
      </header>
      <div className="hra-policy-body">
        <p>{summary}</p>
        {sections.map(([heading,body],i)=>{
          const [before, after] = body.split("{feedback}");
          return <section key={heading}>
          <h2><span aria-hidden="true">{String(i+1).padStart(2,"0")}</span>{heading}</h2>
          <p>{before}{after !== undefined && feedback}{after}</p>
        </section>;
        })}
      </div>
    </article>
  </div>;
}
