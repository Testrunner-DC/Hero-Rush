import { useState } from "react";
import { useLocale } from "../../i18n/locale";
import { roomInviteUrl } from "../../features/battle/presentation/roomInvite";

export default function RoomInvite({ code }: { code: string }) {
  const { t } = useLocale();
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const url = roomInviteUrl(window.location.origin, code);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("manual");
    }
  }
  return <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
    <strong className="select-all font-mono text-4xl tracking-[0.18em]">{code}</strong>
    <button type="button" onClick={copy} className="min-h-11 rounded-md bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-700">
      {t("Copy invite link", "复制邀请链接", "คัดลอกลิงก์เชิญ")}
    </button>
    <p role="status" className="text-xs text-slate-500">
      {state === "copied" ? t("Invite link copied.", "已复制邀请链接。", "คัดลอกลิงก์เชิญแล้ว")
        : state === "manual" ? t("Select and copy this link.", "请选中并复制下方链接。", "เลือกและคัดลอกลิงก์ด้านล่าง")
        : t("Anyone with the link can join while you wait.", "等待期间，持有链接的人都可以加入。", "ผู้ที่มีลิงก์เข้าห้องได้ขณะที่คุณรอ")}
    </p>
    {state === "manual" && <input aria-label={t("Invite link", "邀请链接", "ลิงก์เชิญ")} readOnly value={url}
      onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()}
      className="w-full rounded-md border border-slate-300 p-2 text-sm" />}
  </div>;
}
