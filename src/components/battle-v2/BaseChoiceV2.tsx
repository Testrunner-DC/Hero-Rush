import DecisionDock from "./DecisionDock";
import type { BaseChoice } from "../../features/battle/presentation/cardPlacementV2";
import { useLocale } from "../../i18n/locale";

export default function BaseChoiceV2({ host, choice, submitting, onCancel, onChoose }: {
  host: HTMLElement | null;
  choice: BaseChoice;
  submitting: boolean;
  onCancel: () => void;
  onChoose: (command: BaseChoice["call"] | BaseChoice["deploy"]) => void;
}) {
  const { t } = useLocale();
  return (
    <DecisionDock host={host} title={t("Choose base action", "选择基地操作", "เลือกคำสั่งฐาน")}>
      <div className="hra-base-options">
        <button type="button" disabled={submitting} onClick={() => onChoose(choice.call)} className="bg-[#d73723] text-white">{t("Call to base", "号召到基地区", "เรียกลงฐาน")}</button>
        <button type="button" disabled={submitting} onClick={() => onChoose(choice.deploy)} className="bg-slate-100 text-slate-900">{t("Deploy face down", "基地部署", "วางคว่ำที่ฐาน")}</button>
        <button type="button" onClick={onCancel} className="text-slate-600">{t("Cancel", "取消", "ยกเลิก")}</button>
      </div>
    </DecisionDock>
  );
}
