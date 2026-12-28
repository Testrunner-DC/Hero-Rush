import { createPortal } from "react-dom";
import type { BaseChoice } from "../../features/battle/presentation/cardPlacementV2";
import { useLocale } from "../../i18n/locale";
import { useDecisionOverlay } from "./BattleOverlayV2";

export default function BaseChoiceV2({ choice, submitting, onCancel, onChoose }: {
  choice: BaseChoice;
  submitting: boolean;
  onCancel: () => void;
  onChoose: (command: BaseChoice["call"] | BaseChoice["deploy"]) => void;
}) {
  const { t } = useLocale();
  const { ref, minimize, restore } = useDecisionOverlay(t("Resume base action", "恢复：选择基地操作", "กลับไปเลือกการเล่นฐาน"));
  if (restore) return restore;
  return createPortal(
    <div ref={ref} tabIndex={-1} className="hra-match-modal fixed inset-0 z-[106] grid place-items-center bg-slate-950/35 py-5 pr-5" style={{ paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }} role="dialog" aria-modal="true" aria-label={t("Choose base action", "选择基地操作", "เลือกคำสั่งฐาน")} onMouseDown={(event) => { if (event.currentTarget === event.target) onCancel(); }}>
      <section className="w-full max-w-sm rounded-xl bg-white p-4 text-slate-900 shadow-xl">
        <div className="flex items-center justify-between gap-3"><strong className="text-lg">{t("Choose base action", "选择基地操作", "เลือกคำสั่งฐาน")}</strong><button type="button" onClick={minimize} className="px-2 py-1 text-sm text-slate-600">{t("Minimize", "最小化", "ย่อ")}</button></div>
        <p className="mt-1 text-[13px] leading-5 text-slate-600">{t("Call this card to your base or deploy it face down.", "这张手牌既可以号召到基地区，也可以背面进行基地部署。", "เรียกการ์ดใบนี้ลงฐานหรือวางคว่ำที่ฐาน")}</p>
        <div className="mt-4 grid gap-2">
          <button type="button" disabled={submitting} onClick={() => onChoose(choice.call)} className="rounded-lg bg-[#d73723] px-4 py-2.5 text-sm font-bold">{t("Call to base", "号召到基地区", "เรียกลงฐาน")}</button>
          <button type="button" disabled={submitting} onClick={() => onChoose(choice.deploy)} className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-bold text-stone-950">{t("Deploy face down", "基地部署", "วางคว่ำที่ฐาน")}</button>
          <button type="button" onClick={onCancel} className="rounded-lg px-4 py-2 text-sm text-slate-600">{t("Cancel", "取消", "ยกเลิก")}</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
