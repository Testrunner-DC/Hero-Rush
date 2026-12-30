import { useRef } from "react";
import { useLocale } from "../../i18n/locale";
import { supportConfig } from "./config";

const handle = /^[a-zA-Z0-9_-]+$/;

export default function SupportEntry() {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const { enabled, afdian, kofi } = supportConfig;
  if (!enabled) return null;
  const channels = [
    { name: t("Afdian", "爱发电", "Afdian"), id: afdian, base: "https://afdian.com/a/" },
    { name: "Ko-fi", id: kofi, base: "https://ko-fi.com/" },
  ].filter(({ id }) => handle.test(id));
  if (!channels.length) return null;

  const title = t("Support us", "支持我们", "สนับสนุนเรา");
  return <>
    <button type="button" data-site-support aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <span aria-hidden="true">♥</span>{title}
    </button>
    <dialog ref={dialog} className="hra-news-dialog hra-support" aria-label={title}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <header>
        <strong>{title}</strong>
        <button type="button" aria-label={t("Close","关闭","ปิด")} onClick={() => dialog.current?.close()}>×</button>
      </header>
      <article>
        <p>{t(
          "Enjoy playing here? You can help cover the cost of servers, bandwidth and maintenance.",
          "如果你喜欢在斗界竞技场对战，可以自愿支持服务器、带宽和日常维护开支。",
          "หากคุณสนุกกับการเล่นที่นี่ คุณสามารถช่วยค่าเซิร์ฟเวอร์ แบนด์วิดท์ และค่าดูแลเว็บไซต์ได้ตามความสมัครใจ"
        )}</p>
        <p>{t(
          "Playing is free. Contributions do not grant points, cosmetics or gameplay benefits.",
          "对战免费。赞助不会获得积分、异画、头像、卡背或对战特权。",
          "เล่นได้ฟรี การสนับสนุนไม่ให้คะแนน ของตกแต่ง หรือสิทธิพิเศษในการเล่น"
        )}</p>
        <div>{channels.map(({ name, id, base }) =>
          <a key={base} href={base + id} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
            {name} <span aria-hidden="true">↗</span>
          </a>
        )}</div>
        <p>{t(
          "Links open a third-party site in a new tab. Check the recipient, currency and renewal terms before paying.",
          "将在新标签页打开第三方平台。付款前请核对收款人、币种和续费方式。",
          "ลิงก์จะเปิดเว็บไซต์ภายนอกในแท็บใหม่ โปรดตรวจสอบผู้รับ สกุลเงิน และเงื่อนไขการต่ออายุก่อนชำระเงิน"
        )}</p>
      </article>
    </dialog>
  </>;
}
