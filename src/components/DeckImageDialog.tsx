import { useEffect, useId, useRef, useState } from "react";
import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import {usePrintAccess} from "../hooks/usePrintAccess";
import { previewDeckImage } from "../features/decks/exportDeckImage";
import { useLocale } from "../i18n/locale";
import { deckLabel } from "../i18n/deck";
import { copyDeckText } from "../utils/deckCode";

export default function DeckImageDialog({ db, cardMap, deck, detailPath, imagePath, onClose }: {
  db: CardDatabase; cardMap: Map<string, Card>; deck: Deck;
  detailPath?: string; imagePath?: string; onClose: () => void;
}) {
  const { locale, t } = useLocale();
  const title = deckLabel(deck.name, locale) || t("Deck", "卡组", "เด็ค");
  const access=usePrintAccess();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<{ url: string; locale: string } | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const publicUrl = detailPath ? new URL(detailPath, window.location.origin).href : undefined;
    previewDeckImage(deck, db, cardMap, locale, publicUrl,detailPath?undefined:access).then(blob => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setResult({ url, locale });
    }, () => { if (active) setResult("failed"); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [deck, db, cardMap, locale, detailPath, attempt,access]);

  const preview = result && result !== "failed" && result.locale === locale ? result.url : undefined;
  const close = () => { dialog.current?.close(); onClose(); };
  const copyLabel = t("Copy image link", "复制卡组图链接", "คัดลอกลิงก์ภาพเด็ค");
  return <dialog ref={dialog} aria-labelledby={titleId} className="hra-poster-dialog"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="hra-poster-preview">
      <header>
        <div><h2 id={titleId}>{t("Deck image", "卡组图", "ภาพเด็ค")}</h2><p>{title}</p></div>
        <div className="hra-poster-actions">
          {imagePath && <button type="button" onClick={async () => setCopied(await copyDeckText(new URL(imagePath, window.location.origin).href, copyLabel))}>
            {copied ? t("Link copied", "链接已复制", "คัดลอกลิงก์แล้ว") : copyLabel}
          </button>}
          {preview && <a href={preview} download={`${title}.png`}>{t("Download PNG", "下载 PNG", "ดาวน์โหลด PNG")}</a>}
        </div>
        <button type="button" autoFocus className="hra-poster-close" onClick={close} aria-label={t("Close", "关闭", "ปิด")}>×</button>
      </header>
      {preview ? <img src={preview} alt={t(`Deck image for ${title}`, `${title}的卡组图`, `ภาพเด็ค ${title}`)} />
        : result === "failed" ? <p role="alert" className="p-4">{t("Could not render the deck image.", "卡组图生成失败。", "สร้างภาพเด็คไม่สำเร็จ")} <button className="underline" onClick={() => { setResult(undefined); setAttempt(current => current + 1); }}>{t("Try again", "重试", "ลองอีกครั้ง")}</button></p>
          : <p role="status" className="p-4">{t("Rendering deck image…", "正在生成卡组图…", "กำลังสร้างภาพเด็ค…")}</p>}
    </div>
  </dialog>;
}
