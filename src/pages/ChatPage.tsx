import {usePrintAccess} from "../hooks/usePrintAccess";
import {avatar} from "../utils/outfit";
import {useAuth} from "../hooks/useAuth";
import Social from "../components/Social";
import "../design/workspace.css";
/**
 * ChatPage — 聊天页面 (MSA Light Theme)
 *
 * 社区交流 / 策略讨论界面
 * 支持消息发送、预设话题快捷入口
 * 消息存储在 localStorage，页面刷新后保留
 */

import { useLocale } from "../i18n/locale";
import { useState, useEffect, useRef, useCallback } from "react";

interface ChatMessage {
  id: string;
  role: "user" | "system";
  content: string;
  systemEvent?: "welcome" | "cleared";
  timestamp: number;
}

const STORAGE_KEY = "marvel_tcg_chat_messages";
const MAX_MESSAGES = 200;

function loadMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatMessage[];
      if (Array.isArray(parsed) && !(import.meta.env.DEV && import.meta.env.VITE_LOCAL_ACCOUNT &&
          parsed.length===1 && parsed[0].systemEvent==="welcome")) return parsed;
    }
  } catch {
    // ignore parse errors
  }
  if (import.meta.env.DEV && import.meta.env.VITE_LOCAL_ACCOUNT && location.origin === "http://127.0.0.1:5177") {
    const now = Date.now();
    return [
      {id:"sys-welcome",role:"system",content:"",systemEvent:"welcome",timestamp:now-240000},
      {id:"local-topic",role:"user",content:"有人想试一下双人预组对战吗？",timestamp:now-180000},
      {id:"local-invite",role:"system",content:"示例 · Rival 提议先练习一局，再进好友房。",timestamp:now-120000},
      {id:"local-ready",role:"user",content:"好，我用现实预组，开好房间就发邀请。",timestamp:now-60000},
    ];
  }
  return [
    {
      id: "sys-welcome",
      role: "system",
      content: "",
      systemEvent: "welcome",
      timestamp: Date.now(),
    },
  ];
}

function saveMessages(messages: ChatMessage[]): void {
  try {
    const trimmed = messages.filter(item=>!item.id.startsWith("local-")).slice(-MAX_MESSAGES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export default function ChatPage() {
  const { t } = useLocale();
  const topics = [
    {
      label: t("First deck", "新手求组卡思路", "เด็คสำหรับมือใหม่"),
      prompt: t("Which budget deck would you recommend for a beginner?", "刚入坑，求推荐一套低成本卡组思路！", "เพิ่งเริ่มเล่น มีเด็คประหยัดแนะนำไหม?"),
    },
    {
      label: t("Red cards", "红色属性讨论", "การ์ดสีแดง"),
      prompt: t("Which red cards are strongest right now?", "红色属性目前最强卡牌是哪些？", "ตอนนี้การ์ดสีแดงใบไหนเก่งที่สุด?"),
    },
    {
      label: t("Rush cards", "冲击卡选择", "การ์ดรัช"),
      prompt: t("How do you choose your nine Rush cards?", "9 张冲击卡怎么选最优？大家分享下思路。", "เลือกการ์ดรัช 9 ใบกันอย่างไรบ้าง?"),
    },
    {
      label: t("Find a match", "对战匹配", "หาคู่แข่ง"),
      prompt: t("Anyone up for a game?", "有人在线吗？来一把对战！", "มีใครอยากเล่นด้วยกันไหม?"),
    },
  ];
  const {user}=useAuth();
  const portrait=avatar(usePrintAccess().shop?.equipped.avatar,user?.id,user?.avatar_url);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load messages on mount
  useEffect(() => {
    setMessages(loadMessages());
  }, []);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Persist messages
  useEffect(() => {
    if (messages.length > 0 && !messages[messages.length-1].id.startsWith("local-")) {
      saveMessages(messages);
    }
  }, [messages]);

  const handleSend = useCallback(() => {
    const content = input.trim();
    if (!content) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    // Focus back to input
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [input]);

  const handlePresetTopic = useCallback((prompt: string) => {
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: prompt,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const handleClear = () => {
    if (!confirm(t("Clear all chat history on this device?", "确定要清空此设备上的聊天记录吗？", "ลบประวัติแชตทั้งหมดในอุปกรณ์นี้หรือไม่?"))) return;
    const fresh = [
      {
        id: "sys-welcome",
        role: "system" as const,
        content: "",
        systemEvent: "cleared" as const,
        timestamp: Date.now(),
      },
    ];
    setMessages(fresh);
    saveMessages(fresh);
  };

  return (
    <div className="flex flex-col h-full bg-[#fcfaf7]">
      <Social/>
      {/* ── Chat header ─────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-white border-b border-stone-200 flex-shrink-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="text-sm font-medium text-stone-700">{t("Local chat", "本地聊天", "แชตในอุปกรณ์")}</span>
          <span className="text-xs text-stone-400">· {messages.length} {t(messages.length === 1 ? "message" : "messages", "条消息", "ข้อความ")}</span>
        </div>
        <button
          onClick={handleClear}
          className="shrink-0 text-xs text-stone-500 hover:text-red-600 transition"
        >
          {t("Clear history", "清空记录", "ล้างประวัติ")}
        </button>
      </div>

      {/* ── Messages area ───────────────────────────────────────── */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto scrollbar-thin px-4 py-3 space-y-3"
      >
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} portrait={portrait} />
        ))}
      </div>

      {/* ── Preset topics ───────────────────────────────────────── */}
      <div className="flex items-center gap-1.5 px-4 py-2 border-t border-stone-200 bg-white flex-shrink-0 overflow-x-auto scrollbar-thin">
        <span className="text-xs text-stone-400 whitespace-nowrap flex-shrink-0">{t("Topics", "话题", "หัวข้อ")}</span>
        {topics.map((topic) => (
          <button
            key={topic.label}
            onClick={() => handlePresetTopic(topic.prompt)}
            className="px-2.5 py-1 text-xs rounded-full bg-stone-50 text-stone-500 hover:bg-red-50 hover:text-red-600 transition whitespace-nowrap flex-shrink-0 border border-stone-200"
          >
            {topic.label}
          </button>
        ))}
      </div>

      {/* ── Input area ──────────────────────────────────────────── */}
      <div className="flex items-center gap-2 px-4 py-3 bg-white border-t border-stone-200 flex-shrink-0">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={t("Type a message and press Enter…", "输入消息，按 Enter 发送…", "พิมพ์ข้อความแล้วกด Enter…")}
          className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg bg-white border border-stone-200 text-stone-700 placeholder-stone-400 focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 transition"
        />
        <button
          onClick={handleSend}
          disabled={!input.trim()}
          className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500 text-white hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition whitespace-nowrap shadow-sm"
        >
          {t("Send", "发送", "ส่ง")}
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────

function MessageBubble({ message,portrait }: { message: ChatMessage;portrait?:string }) {
  const { t } = useLocale();

  if (message.role === "system") {
    // Old local history used the same ID for the greeting and the clear-history notice.
    const cleared = message.systemEvent === "cleared" || message.content === "聊天记录已清空。欢迎继续交流！";
    const content = cleared
      ? t("Chat history cleared.", "聊天记录已清空。", "ล้างประวัติแชตแล้ว")
      : message.id === "sys-welcome"
        ? t("Messages stay on this device. Other players cannot see them.", "消息仅保存在此设备，其他玩家无法看到。", "ข้อความบันทึกไว้ในอุปกรณ์นี้เท่านั้น ผู้เล่นคนอื่นจะมองไม่เห็น")
        : message.content;
    return (
      <div className="flex justify-center">
        <div className="max-w-[80%] px-3 py-2 rounded-lg bg-white border border-stone-200 text-center shadow-sm">
          <p className="text-xs text-stone-500 leading-relaxed">{content}</p>
          <p className="text-[10px] text-stone-400 mt-1">{formatTime(message.timestamp)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2.5">
      {/* Avatar */}
      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-red-100 border border-red-200 flex items-center justify-center">
        {portrait?<img alt="" className="size-8 rounded-full" src={portrait}/>:<span className="text-xs font-bold text-red-600">{t("Me", "我", "ฉัน")}</span>}
      </div>
      {/* Bubble */}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 mb-0.5">
          <span className="text-xs font-medium text-stone-700">{t("Player", "玩家", "ผู้เล่น")}</span>
          <span className="text-[10px] text-stone-400">{formatTime(message.timestamp)}</span>
        </div>
        <div className="inline-block max-w-full px-3 py-2 rounded-lg rounded-tl-none bg-stone-50 border border-stone-200">
          <p className="text-sm text-stone-800 leading-relaxed break-words whitespace-pre-wrap">
            {message.content}
          </p>
        </div>
      </div>
    </div>
  );
}
