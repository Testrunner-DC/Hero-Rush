import { useLocale } from "../i18n/locale";
import { useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useDeckPublisher } from "../hooks/useDeckPublisher";
import type { Card, DeckEntry } from "@hero-rush/game-core/card";
import { inspectMainDeck, validRushSelection } from "../utils/deckBuilding";

interface PublishDeckModalProps {
  cardMap: ReadonlyMap<string, Card>;
  deckName: string;
  cards: DeckEntry[];
  rush: DeckEntry[];
  onPublished?: () => void;
  onClose: () => void;
}

export default function PublishDeckModal(props: PublishDeckModalProps) {
  const { user } = useAuth();
  return user ? <PublishForm key={user.id} {...props} rush={props.rush ?? []} userId={user.id} /> : null;
}

function PublishForm({ deckName, cards, rush, cardMap, userId, onPublished, onClose }: PublishDeckModalProps & { userId: string }) {
  const valid = inspectMainDeck(cards, cardMap).allValid && validRushSelection(rush, cardMap);
  const { t } = useLocale();
  const [title, setTitle] = useState(deckName);
  const [description, setDescription] = useState("");
  const { submit, submitting, failed, canClose } = useDeckPublisher(userId, cards, rush, () => {
    onPublished?.();
    onClose();
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (valid) void submit(title, description);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => { if (canClose()) onClose(); }} />
      <div className="relative z-10 w-full max-w-sm mx-4 bg-white rounded-xl border border-stone-200 shadow-xl animate-slideUp">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <h2 className="text-base font-bold text-stone-800">{t("Publish to the community", "发布到广场", "เผยแพร่สู่ชุมชน")}</h2>
          <button
            onClick={() => { if (canClose()) onClose(); }}
            className="w-7 h-7 rounded-full bg-stone-100 text-stone-400 hover:bg-stone-200 hover:text-stone-600 transition flex items-center justify-center"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form aria-busy={submitting} onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-stone-600">{t("Main","主卡组","เด็คหลัก")} {cards.reduce((n,e)=>n+e.count,0)} · {t("Rush","冲击卡组","เด็ครัช")} {rush.length ? rush.reduce((n,e)=>n+e.count,0) : t("Auto","自动","อัตโนมัติ")}</p>
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">{t("Deck title", "卡组标题", "ชื่อเด็ค")}</label>
            <input
              type="text"
              disabled={submitting} value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("Name your deck", "给你的卡组起个名字", "ตั้งชื่อเด็คของคุณ")}
              className="auth-input"
              maxLength={50}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">{t("Description (optional)", "描述（可选）", "คำอธิบาย (ไม่บังคับ)")}</label>
            <textarea
              disabled={submitting} value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("Describe your deck strategy…", "简单描述一下你的卡组思路...", "อธิบายกลยุทธ์ของเด็ค…")}
              className="auth-input resize-none"
              rows={3}
              maxLength={500}
            />
          </div>

          {failed && <p role="alert" className="text-sm text-red-600">{t(
            "Publishing failed. Your deck is unchanged. Try again.", "发布失败，卡组未改动，请重试。", "เผยแพร่ไม่สำเร็จ เด็คของคุณยังคงเดิม โปรดลองอีกครั้ง"
          )}</p>}
          {!valid && <p role="alert" className="text-sm text-red-600">{t(
            "Check the main and rush decks in the builder before publishing.",
            "主卡组或冲击卡组不符合构筑条件，请先在组卡器中检查。",
            "กรุณาตรวจเด็คหลักและเด็ครัชก่อนเผยแพร่"
          )}</p>}
          <button type="submit" disabled={!valid || submitting || !title.trim()} className="auth-btn">
            {submitting ? t("Publishing…", "发布中...", "กำลังเผยแพร่…") : t("Publish", "发布", "เผยแพร่")}
          </button>
        </form>
      </div>
    </div>
  );
}
