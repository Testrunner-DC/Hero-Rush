import { cardTextFor } from "../i18n/cardText";
import { translator, type Locale } from "../i18n/locale";
import { faceLanguageFor, resolveCardAssets, type FaceLanguage } from "../lib/cardAssets";
import type { Card, Deck } from "@hero-rush/game-core/card";

const cardWidth = 132;
const cardHeight = 184;
const font = 'Arial, "Microsoft YaHei", Tahoma, sans-serif';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Card image unavailable"));
    image.src = url;
  });
}

async function drawPrint(ctx: CanvasRenderingContext2D, card: Card, face: FaceLanguage, x: number, y: number) {
  const candidates = await resolveCardAssets(card.id, card.image_url, "thumb", face);
  for (const candidate of candidates) {
    // Keep the canvas origin-clean. The resolver orders local English originals
    // and WebP sizes before Chinese fallback art. Never draw legacy or CDN URLs.
    if (candidate.kind !== "same-origin") continue;
    try {
      const url = new URL(candidate.url, location.href);
      if (url.origin !== location.origin) continue;
      const englishOriginal = candidate.faceLanguage === "en" && /\.(?:png|jpe?g)$/i.test(url.pathname);
      if (!englishOriginal && !/\.webp$/i.test(url.pathname)) continue;
      ctx.drawImage(await loadImage(url.href), x, y, cardWidth, cardHeight);
      return candidate;
    } catch { /* try the next local size or language */ }
  }
}

function drawSummary(ctx: CanvasRenderingContext2D, card: Card, face: FaceLanguage, x: number, y: number) {
  const text = cardTextFor(face, card);
  const width = cardWidth - 10;
  // Leave the original illustration, SAMPLE marking and footer in the full portrait.
  ctx.fillStyle = "#101620";
  ctx.fillRect(x + 4, y + 109, cardWidth - 8, 66);
  ctx.fillStyle = "#fff";
  ctx.font = `bold 8px ${font}`;
  ctx.fillText(text.language === face ? text.name : card.card_no, x + 5, y + 118, width);
  ctx.font = `bold 7px ${font}`;
  if (card.card_type === 1) {
    const power = card.power ?? (card.dp_value ?? 0) * 500;
    ctx.fillText(`Lv${card.cost}   R-${card.r ?? 1}   ${power}`, x + 5, y + 127, width - 42);
  }
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("SAMPLE", x + 98, y + 127, 29);
  if (!text.effect || text.language !== face) return;

  // Fit the entire summary, including long effects, without running into the next card.
  const tokens = face === "zh" ? Array.from(text.effect) : text.effect.split(/\s+/);
  const separator = face === "zh" ? "" : " ";
  let lines: string[] = [];
  let size = 7;
  for (; size >= 3; size -= 0.5) {
    ctx.font = `${size}px ${font}`;
    lines = [""];
    for (const token of tokens) {
      const current = lines[lines.length - 1];
      const next = current ? current + separator + token : token;
      if (current && ctx.measureText(next).width > width) lines.push(token);
      else lines[lines.length - 1] = next;
    }
    if (lines.length * size * 1.15 <= 44) break;
  }
  const spacing = Math.min(size * 1.15, 44 / lines.length);
  lines.forEach((line, i) => ctx.fillText(line, x + 5, y + 129 + (i + 1) * spacing, width));
}

export async function createDeckImageBlob(deck: Deck, cardMap: Map<string, Card>, locale: Locale): Promise<Blob> {
  const t = translator(locale);
  const face = faceLanguageFor(locale);
  const columns = 10;
  const gap = 14;
  const startX = 60;
  const startY = 135;
  const height = Math.max(900, startY + Math.ceil(deck.main_deck.length / columns) * (cardHeight + 20));
  const canvas = document.createElement("canvas");
  canvas.width = 1600 * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("Canvas is unavailable.", "浏览器不支持生成卡组图", "เบราว์เซอร์ไม่รองรับการสร้างภาพเด็ค"));

  context.scale(2, 2);
  context.fillStyle = "#fcfaf7";
  context.fillRect(0, 0, 1600, height);
  context.fillStyle = "#1c1917";
  context.font = `bold 42px ${font}`;
  context.fillText(deck.name || t("Untitled deck", "未命名卡组", "เด็คไม่มีชื่อ"), 60, 70, 1480);
  context.fillStyle = "#78716c";
  context.font = `20px ${font}`;
  const count = deck.main_deck.reduce((sum, entry) => sum + entry.count, 0);
  const label = t(`Main deck · ${count} ${count === 1 ? "card" : "cards"}`, `主卡组 ${count} 张`, `เด็คหลัก ${count} ใบ`);
  context.fillText(`${label} · HeroRushArena`, 60, 105);

  await Promise.all(deck.main_deck.map(async (entry, index) => {
    const card = cardMap.get(entry.card_no);
    const x = startX + (index % columns) * (cardWidth + gap);
    const y = startY + Math.floor(index / columns) * (cardHeight + 20);
    const print = card && await drawPrint(context, card, face, x, y);
    if (!print) {
      context.fillStyle = "#e7e5e4";
      context.fillRect(x, y, cardWidth, cardHeight);
      context.fillStyle = "#1c1917";
      context.font = `bold 13px ${font}`;
      context.fillText(entry.card_no, x + 8, y + 64, cardWidth - 16);
    }
    if (card && !print) drawSummary(context, card, face, x, y);
    context.fillStyle = "#dc2626";
    context.beginPath();
    context.arc(x + cardWidth - 12, y + 14, 17, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "white";
    context.font = `bold 17px ${font}`;
    context.textAlign = "center";
    context.fillText(`×${entry.count}`, x + cardWidth - 12, y + 20);
    context.textAlign = "left";
  }));

  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error(t("Deck image export failed.", "卡组图生成失败", "สร้างภาพเด็คไม่สำเร็จ"))),
    "image/png",
  ));
}

export async function downloadDeckImage(deck: Deck, cardMap: Map<string, Card>, locale: Locale): Promise<void> {
  const blob = await createDeckImageBlob(deck, cardMap, locale);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${deck.name || translator(locale)("Deck", "卡组", "เด็ค")}.png`;
  anchor.click();
  URL.revokeObjectURL(url);
}
