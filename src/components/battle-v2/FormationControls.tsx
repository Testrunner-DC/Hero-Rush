import SpaceAction from "./SpaceAction";
import { useLocale } from "../../i18n/locale";

export default function FormationControls({ changed, busy, restore, confirm }: {
  changed: boolean; busy: boolean; restore: () => void; confirm: () => void;
}) {
  const { t } = useLocale();
  return <div className="hra-arrange">
    <span>{t("Drag to swap or tap two slots", "拖动换位，或依次点选两格", "ลากเพื่อสลับหรือแตะสองช่อง")}</span>
    <button type="button" onClick={restore} disabled={busy || !changed}>{t("Reset", "恢复", "รีเซ็ต")}</button>
    <SpaceAction className="hra-commit" onClick={confirm} disabled={busy} contract="hero-rush-v2-confirm-layout">
      {busy ? t("Confirming…", "确认中…", "กำลังยืนยัน…")
        : changed ? t("Confirm formation", "确认阵型", "ยืนยันตำแหน่ง") : t("Keep formation", "保持阵型", "คงตำแหน่งเดิม")}
    </SpaceAction>
  </div>;
}
