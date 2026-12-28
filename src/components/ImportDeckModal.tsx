import { useLocale } from "../i18n/locale";
/**
 * ImportDeckModal — modal for pasting and importing a shared deck code
 *
 * Supports existing deck codes and MHR compact codes and links.
 * Shows inline error on invalid input.
 * MSA Light Theme.
 */

import { useState } from "react";
import type { Deck } from "@hero-rush/game-core/card";
import { deckImportError } from "../i18n/deck";
import { extractDeckCode, inspectDeckCode } from "../utils/deckCode";

interface Props {
  initialCode?: string;
  onImport: (deck: Deck) => void;
  onClose: () => void;
}

export default function ImportDeckModal({ initialCode = "", onImport, onClose }: Props) {
  const { t } = useLocale();
  const [text, setText] = useState(initialCode);
  const [error, setError] = useState<string | null>(() => {
    if (!initialCode) return null;
    const { deck, unsupported } = inspectDeckCode(initialCode);
    return deck ? null : deckImportError(unsupported, t);
  });

  const handleImport = () => {
    setError(null);
    const code = extractDeckCode(text);
    if (!code) {
      setError(t("Enter a deck code or a share link.", "无法提取卡组码，请检查输入", "กรุณาใส่รหัสเด็คหรือลิงก์แชร์"));
      return;
    }
    const { deck, unsupported } = inspectDeckCode(code);
    if (!deck) {
      setError(deckImportError(unsupported, t));
      return;
    }
    onImport(deck);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      handleImport();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog" aria-modal="true" aria-labelledby="import-deck-title"
        className="bg-white rounded-xl shadow-lg p-5 w-[400px] max-w-[90vw] max-h-[95dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title */}
        <h2 id="import-deck-title" className="text-sm font-bold text-stone-800 mb-3">{t("Import deck", "导入卡组", "นำเข้าเด็ค")}</h2>

        {/* Description */}
        <p className="text-xs text-stone-600 mb-2 leading-relaxed">
          {t("Paste an HRA or MHR Deck compact code, or a share link.", "粘贴本平台卡组码、MHR Deck 紧凑码或分享链接。", "วางรหัสเด็ค HRA รหัสแบบย่อของ MHR Deck หรือลิงก์แชร์")}
        </p>
        <p className="text-xs text-stone-500 mb-3 leading-relaxed">
          {t(
            "MHR imports use local character cards only. Alternate art merges by card number. Unsupported cards or excess copies cancel the entire import.",
            "MHR 仅导入本地卡池中的角色卡，异画按卡号合并。含不支持的卡牌或数量超限时，整套取消导入。",
            "MHR รองรับเฉพาะตัวละครในคลังนี้ ภาพต่างแบบจะรวมตามรหัสการ์ด หากมีการ์ดที่ไม่รองรับหรือเกินจำนวน ระบบจะยกเลิกการนำเข้าทั้งเด็ค",
          )}
        </p>

        {/* Textarea */}
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={handleKeyDown}
          rows={3}
          placeholder={t("Paste deck code…", "粘贴卡组码...", "วางรหัสเด็ค…")}
          className="w-full bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-700 placeholder-stone-400 px-3 py-2 font-mono resize-none focus:outline-none focus:border-msa-500 focus:ring-2 focus:ring-red-100 transition"
          autoFocus
        />

        {/* Error */}
        {error && (
          <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>
        )}

        {/* Buttons */}
        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-stone-500 bg-stone-100 hover:bg-stone-200 rounded transition font-medium"
          >
            {t("Cancel", "取消", "ยกเลิก")}
          </button>
          <button
            onClick={handleImport}
            disabled={!text.trim()}
            className="px-4 py-1.5 text-xs bg-msa-600 text-white hover:bg-msa-500 rounded transition font-medium disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {t("Import", "导入", "นำเข้า")}
          </button>
        </div>
      </div>
    </div>
  );
}
