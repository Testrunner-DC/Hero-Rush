import "../design/workspace.css";
/**
 * SettingsPage — 设置页面 (MSA Light Theme)
 *
 * 应用设置：卡牌显示、组卡默认值、数据管理、关于
 * 设置存储在 localStorage，页面刷新后保留
 */

import { useLocale } from "../i18n/locale";
import { setTheme, ThemePicker } from "../design/theme";
import "../design/settings.css";
import { useMusic } from "../features/music/Music";
import { musicDefaults } from "../features/music/score";
import { LanguagePicker } from "../i18n/LanguagePicker";
import { setBattleCompactCards, useBattleCompactCards } from "../hooks/useBattleCompactCards";
import { changeFeedback, feedbackDefaults, useBattleMotion, useBattleFeedback } from "../hooks/useBattleFeedback";
import { useState, useCallback, useEffect } from "react";

import { DEFAULT_SETTINGS, STORAGE_KEY, loadSettings, saveSettings, type AppSettings } from "../lib/displaySettings";

export default function SettingsPage() {
  const { t } = useLocale();
  const battleCompact = useBattleCompactCards();
  const feedback = useBattleFeedback();
  const animation = useBattleMotion();
  const { settings: music, update: updateMusic } = useMusic();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setSettings(loadSettings());
    setLoaded(true);
  }, []);

  // Auto-save on change
  useEffect(() => {
    if (!loaded) return;
    setSavedFlash(saveSettings(settings));
    const timer = setTimeout(() => setSavedFlash(false), 1500);
    return () => clearTimeout(timer);
  }, [settings, loaded]);

  const update = useCallback(<K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleReset = useCallback(() => {
    if (!confirm(t("Reset theme, music, battle, card and deck settings?", "恢复主题、音乐、对战、卡牌与组卡默认设置吗？", "คืนค่าธีม เพลง การต่อสู้ การแสดงการ์ดและการจัดเด็คเป็นค่าเริ่มต้นหรือไม่?"))) return;
    updateMusic(musicDefaults);
    setBattleCompactCards(false);
    setTheme(null);
    changeFeedback(feedbackDefaults);
    setSettings({ ...DEFAULT_SETTINGS });
  }, [t, updateMusic]);

  const handleClearData = useCallback(() => {
    if (!confirm(t(
      "Delete chat history on this device and reset theme, music, battle, card and deck settings? This cannot be undone.",
      "删除此设备上的聊天记录，并恢复主题、音乐、对战、卡牌与组卡默认设置吗？此操作不可撤销。",
      "ลบประวัติแชตในอุปกรณ์นี้ พร้อมคืนค่าธีม เพลง การต่อสู้ การแสดงการ์ดและการจัดเด็คหรือไม่? การดำเนินการนี้ย้อนกลับไม่ได้",
    ))) return;
    try {
      localStorage.removeItem("marvel_tcg_chat_messages");
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      alert(t("Cannot clear local storage.", "无法清理本地存储。", "ล้างข้อมูลในอุปกรณ์ไม่ได้"));
      return;
    }
    setBattleCompactCards(false);
    setTheme(null);
    changeFeedback(feedbackDefaults);
    updateMusic(musicDefaults);
    setSettings({ ...DEFAULT_SETTINGS });
    alert(t("Local records cleared.", "本地记录已清除。", "ลบข้อมูลในอุปกรณ์แล้ว"));
  }, [t, updateMusic]);

  return (
    <div className="hra-settings h-full overflow-y-auto scrollbar-thin">
      <div className="max-w-2xl mx-auto px-6 py-8 space-y-6">
        {/* ── Page header ─────────────────────────────────────── */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-stone-800">{t("Settings", "设置", "การตั้งค่า")}</h1>
            <p className="text-sm text-stone-400 mt-0.5">{t("Customize your view on this device", "自定义此设备上的使用体验", "ปรับการแสดงผลในอุปกรณ์นี้")}</p>
          </div>
          {savedFlash && (
            <span className="text-xs text-green-600 animate-fadeIn flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              {t("Saved", "已保存", "บันทึกแล้ว")}
            </span>
          )}
        </div>

        <SettingsSection title={t("Appearance", "外观", "รูปลักษณ์")} icon="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM12 2v20">
          <ThemePicker />
        </SettingsSection>
        <SettingsSection title={t("Language", "语言", "ภาษา")} icon="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM2 12h20M12 2c-5 5-5 15 0 20M12 2c5 5 5 15 0 20">
          <LanguagePicker />
          <p className="text-sm leading-relaxed text-stone-600">
            {t(
              "Chinese prefers Chinese prints. English and Thai prefer English prints. If unavailable, the same print in another language is shown. Read translations in the card details.",
              "中文优先使用中文卡图，英文和泰文优先使用英文卡图。缺图时显示同一印次的其他语种原图，译文可在详情中查看。",
              "ภาษาจีนใช้ภาพการ์ดจีน ส่วนภาษาอังกฤษและไทยใช้ภาพการ์ดอังกฤษ หากไม่มีจะแสดงภาพฉบับพิมพ์เดียวกันในภาษาอื่น ดูคำแปลได้ในรายละเอียดการ์ด",
            )}
          </p>
        </SettingsSection>

        <SettingsSection title={t("Music", "音乐", "เพลง")} icon="M9 17V6l11-2v11M9 10l11-2M9 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M20 15a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0">
          <div data-music-control className="space-y-3">
            <ToggleRow label={t("Background music", "背景音乐", "เพลงพื้นหลัง")}
              desc={t("Changes with each scene and pauses in the background.", "随场景切换，页面转入后台时自动暂停。", "เปลี่ยนตามฉากและหยุดชั่วคราวเมื่อสลับแท็บ")}
              checked={music.enabled} onChange={enabled => updateMusic({ enabled, volume: music.volume || musicDefaults.volume })} />
            <label className="flex items-center gap-2 text-sm text-stone-700">
              {t("Music volume", "音乐音量", "ระดับเสียงเพลง")}
              <input type="range" data-music-volume min="0" max="100" step="1" disabled={!music.enabled}
                className="min-w-0 flex-1 accent-red-600" value={music.volume} onChange={e => updateMusic({ volume: e.currentTarget.valueAsNumber })} />
              <span className="w-10 text-right tabular-nums">{music.volume}%</span>
            </label>
          </div>
        </SettingsSection>

        <SettingsSection title={t("Response windows", "应对时机", "จังหวะโต้กลับ")} icon="M12 2L4 5v7q1 6 8 10 7-4 8-10V5Z">
          <ToggleRow label={t("Auto-pass against bots when no counter is available", "对战陪练时，无可用应对自动通过", "ผ่านอัตโนมัติเมื่อโต้กลับไม่ได้ขณะเล่นกับบอต")}
            desc={t("Online matches always wait for you to protect hidden information.", "关闭后每次应对都等待操作。联机始终手动，避免响应速度暴露手牌信息。", "การเล่นออนไลน์จะรอคุณเสมอเพื่อป้องกันข้อมูลในมือรั่วไหล")}
            checked={settings.autoPassEmpty} onChange={value => update("autoPassEmpty", value)} />
        </SettingsSection>

        <SettingsSection title={t("Battle feedback", "对战音效与动效", "เสียงและภาพในการต่อสู้")} icon="M3 9h4l5-4v14l-5-4H3z M16 9a5 5 0 0 1 0 6M19 5a10 10 0 0 1 0 14">
          <ToggleRow label={t("Sound effects", "对战音效", "เสียงเอฟเฟกต์")}
            desc={t("Deals, draws, card play, powers and combat.", "发牌、抽牌、出牌、发动卡效和交战时播放。", "เล่นเมื่อแจก จั่ว วางการ์ด ใช้พลัง และต่อสู้")}
            checked={feedback.sound} onChange={sound => changeFeedback({ sound })} />
          <label data-battle-volume className="flex items-center gap-2 text-sm text-stone-700">
            {t("Volume", "音量", "ระดับเสียง")}
            <input type="range" min="0" max="100" step="1" disabled={!feedback.sound} value={feedback.volume}
              className="min-w-16 flex-1 accent-red-600" onChange={e => changeFeedback({ volume: e.currentTarget.valueAsNumber })} />
            <span className="w-10 text-right tabular-nums">{feedback.volume}%</span>
          </label>
          <ToggleRow label={t("Card and battle animations", "卡牌与对战动效", "ภาพเคลื่อนไหวของการ์ดและการต่อสู้")}
            desc={animation.blocked
              ? t("Your system reduces motion. Turn this on to allow card hover and battle animations in HRA.", "系统已开启减少动态效果。打开此开关可在 HRA 内启用卡片悬停和对战动效。", "ระบบลดการเคลื่อนไหวอยู่ เปิดเพื่อใช้เอฟเฟกต์การ์ดและการต่อสู้ใน HRA")
              : animation.motion
                ? t("Cards lift on hover and animations play in battle.", "卡组、查卡和组卡器的卡片悬停会上浮，对战动效已开启。", "การ์ดลอยเมื่อชี้ และภาพเคลื่อนไหวในการต่อสู้เปิดอยู่")
                : t("Card hover and battle animations are off.", "卡片悬停动效和对战动效已关闭。", "ปิดเอฟเฟกต์การ์ดและการต่อสู้แล้ว")}
            checked={animation.motion} onChange={motion => changeFeedback({
              motion, motionOverride: motion ? true : undefined,
            })} />
        </SettingsSection>

        {/* ── Card Display ────────────────────────────────────── */}
        <SettingsSection title={t("Card display", "卡牌显示", "การแสดงการ์ด")} icon="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z">
          <ToggleRow
            label={t("Compact battle cards", "对战短卡", "การ์ดแบบย่อในสนามรบ")}
            desc={t(
              "Use compact cards on wide screens. Narrow screens always use compact cards. Details show full cards.",
              "宽屏下战区、手牌与基地使用短卡。窄屏自动使用短卡，详情始终显示完整卡面。",
              "ใช้การ์ดแบบย่อบนจอกว้าง จอแคบใช้แบบย่ออัตโนมัติ รายละเอียดแสดงเต็มใบ",
            )}
            checked={battleCompact}
            onChange={setBattleCompactCards}
          />
          <ToggleRow
            label={t("Show card images", "显示卡牌图片", "แสดงรูปการ์ด")}
            desc={t("Hide thumbnails in search and deck building to save data.", "关闭后隐藏查卡和组卡列表缩略图，详情和对战仍显示原图。", "ปิดเพื่อซ่อนภาพย่อในหน้าค้นหาและจัดเด็ค")}
            checked={settings.showCardImages}
            onChange={(v) => update("showCardImages", v)}
          />
          <SelectRow
            label={t("Default sort", "默认排序方式", "การเรียงลำดับเริ่มต้น")}
            desc={t("How to sort the card catalog.", "卡牌图鉴页面的默认排序", "ใช้กับหน้ารายการการ์ด")}
            value={settings.defaultSort}
            options={[
              { value: "card_no", label: t("Card number", "按编号", "รหัสการ์ด") },
              { value: "cost", label: t("Level", "按等级", "เลเวล") },
              { value: "power", label: t("Power", "按战力", "พลัง") },
              { value: "name", label: t("Name", "按名称", "ชื่อ") },
            ]}
            onChange={(v) => update("defaultSort", v as AppSettings["defaultSort"])}
          />
          <SelectRow
            label={t("Cards per row", "每行卡牌数", "จำนวนการ์ดต่อแถว")}
            desc={t("Maximum columns in the catalog.", "查卡页每行最多显示的列数", "จำนวนคอลัมน์สูงสุดในหน้าค้นหา")}
            value={String(settings.cardsPerRow)}
            options={["4", "5", "6", "7"].map(value => ({ value, label: t(`${value} columns`, `${value} 列`, `${value} คอลัมน์`) }))}
            onChange={(v) => update("cardsPerRow", Number(v) as AppSettings["cardsPerRow"])}
          />
        </SettingsSection>

        {/* ── Deck Builder ────────────────────────────────────── */}
        <SettingsSection title={t("Deck builder", "组卡器", "จัดเด็ค")} icon="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z">
          <ToggleRow
            label={t("Remember draft", "保留组牌草稿", "จำเด็คฉบับร่าง")}
            desc={t("Restore the last draft on this device without changing saved decks.", "在本机恢复上次编辑的草稿，已保存卡组保持不变。", "เปิดฉบับร่างล่าสุดในอุปกรณ์นี้โดยไม่เขียนทับเด็คที่บันทึกไว้")}
            checked={settings.autoSaveDeck}
            onChange={(v) => update("autoSaveDeck", v)}
          />
          <ToggleRow
            label={t("Confirm before clearing", "清空前确认", "ยืนยันก่อนล้างเด็ค")}
            desc={t("Ask before removing every card from a deck.", "清空卡组时弹出确认对话框", "ถามก่อนนำการ์ดทั้งหมดออกจากเด็ค")}
            checked={settings.confirmClearDeck}
            onChange={(v) => update("confirmClearDeck", v)}
          />
          <ToggleRow
            label={t("Compact mode", "紧凑模式", "โหมดกะทัดรัด")}
            desc={t("Use less space in the deck builder.", "组卡器使用更紧凑的布局", "ลดระยะห่างในหน้าจัดเด็ค")}
            checked={settings.compactDeckBuilder}
            onChange={(v) => update("compactDeckBuilder", v)}
          />
        </SettingsSection>

        {/* ── Data Management ─────────────────────────────────── */}
        <SettingsSection title={t("Data on this device", "数据管理", "ข้อมูลในอุปกรณ์นี้")} icon="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3">
          <div className="space-y-3">
            <DataRow
              label={t("Chat messages", "聊天记录", "ข้อความแชต")}
              value={String(getChatMessageCount())}
            />
            <DataRow
              label={t("Storage used", "存储用量", "พื้นที่จัดเก็บที่ใช้")}
              value={getStorageSize() ?? t("Unknown", "未知", "ไม่ทราบ")}
            />
          </div>
          <div className="pt-3 border-t border-stone-100 space-y-2">
            <button
              onClick={handleReset}
              className="w-full py-2 text-sm rounded-lg bg-stone-50 text-stone-500 hover:text-stone-700 border border-stone-200 transition"
            >
              {t("Reset theme, music, battle, card and deck settings", "恢复主题、音乐、对战、卡牌与组卡默认设置", "คืนค่าธีม เพลง การต่อสู้ การแสดงการ์ดและการจัดเด็ค")}
            </button>
            <button
              onClick={handleClearData}
              className="w-full py-2 text-sm rounded-lg bg-red-50 text-red-600 hover:bg-red-100 border border-red-200 transition"
            >
              {t("Clear local records", "清除本地记录", "ลบข้อมูลในอุปกรณ์")}
            </button>
          </div>
        </SettingsSection>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Helper functions for data display
// ─────────────────────────────────────────────────────────────────────────

function getChatMessageCount(): number {
  try {
    const raw = localStorage.getItem("marvel_tcg_chat_messages");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
    }
  } catch {
    // ignore
  }
  return 0;
}

function getStorageSize(): string | null {
  try {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) {
        const value = localStorage.getItem(key);
        if (value) total += value.length + key.length;
      }
    }
    if (total < 1024) return `${total} B`;
    if (total < 1024 * 1024) return `${(total / 1024).toFixed(1)} KB`;
    return `${(total / (1024 * 1024)).toFixed(2)} MB`;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────

function SettingsSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-card">
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-stone-100">
        <svg className="w-4 h-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
        </svg>
        <h2 className="text-sm font-bold text-stone-800">{title}</h2>
      </div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  );
}

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-auto basis-40">
        <p className="text-sm text-stone-700">{label}</p>
        <p className="text-xs text-stone-400 mt-0.5">{desc}</p>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`flex-shrink-0 relative w-11 h-6 rounded-full transition ${
          checked ? "bg-red-500" : "bg-stone-300"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

function SelectRow({
  label,
  desc,
  value,
  options,
  onChange,
}: {
  label: string;
  desc: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-auto basis-40">
        <p className="text-sm text-stone-700">{label}</p>
        <p className="text-xs text-stone-400 mt-0.5">{desc}</p>
      </div>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-shrink-0 px-3 py-1.5 text-sm rounded-lg bg-white border border-stone-200 text-stone-700 focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 transition cursor-pointer"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function DataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-stone-500">{label}</span>
      <span className="text-sm text-stone-700 font-medium">{value}</span>
    </div>
  );
}
