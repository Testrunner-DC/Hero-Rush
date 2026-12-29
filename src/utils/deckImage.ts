import { cardTextFor } from "../i18n/cardText";
import { attributeLabel, deckLabel } from "../i18n/deck";
import { translator, type Locale } from "../i18n/locale";
import { faceLanguageFor, resolveCardAssets, type FaceLanguage } from "../lib/cardAssets";
import type { Card, Deck, DeckEntry } from "@hero-rush/game-core/card";
import { stackDeckEntries } from "../features/decks/deckStacks";
import {entryFace} from "./outfit";
import { create } from "qrcode";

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
      const image = await loadImage(url.href);
      if (candidate.artOnly) {
        ctx.drawImage(image, 0, 0, image.width, image.height * .55, x, y, cardWidth, 102);
        drawSummary(ctx, card, face, x, y);
      } else ctx.drawImage(image, x, y, cardWidth, cardHeight);
      return candidate;
    } catch { /* try the next local size or language */ }
  }
}

function deckPalette(cardMap: Map<string, Card>, entries: DeckEntry[]) {
  const colors = new Map<number, Card>();
  for (const entry of entries) {
    const card = entryFace(cardMap,entry);
    if (card) colors.set(card.attribute, card);
  }
  return [...colors.values()];
}

function drawQr(context: CanvasRenderingContext2D, url: string, x: number, y: number) {
  const { modules } = create(url, { errorCorrectionLevel: "M" });
  const step = Math.max(1, Math.floor(164 / (modules.size + 8)));
  const padding = Math.floor((164 - modules.size * step) / 2);
  context.fillStyle = "#fff";
  context.fillRect(x, y, 164, 164);
  context.fillStyle = "#11182a";
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col)) context.fillRect(x + padding + col * step, y + padding + row * step, step, step);
    }
  }
}

function cutPanel(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, cut: number) {
  context.beginPath();
  context.moveTo(x + cut, y);
  context.lineTo(x + width, y);
  context.lineTo(x + width - cut, y + height);
  context.lineTo(x, y + height);
  context.closePath();
  context.fill();
}

function drawSummary(ctx: CanvasRenderingContext2D, card: Card, face: FaceLanguage, x: number, y: number) {
  const text = cardTextFor(face, card);
  const width = cardWidth - 10;
  // Cover the entire text area, including the edges.
  ctx.fillStyle = "#101620";
  ctx.fillRect(x, y + 101, cardWidth, cardHeight - 101);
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

export async function createDeckImageBlob(deck: Deck, cardMap: Map<string, Card>, locale: Locale, publicUrl?: string): Promise<Blob> {
  const t = translator(locale);
  const face = faceLanguageFor(locale);
  const columns = 6;
  const gap = 14;
  const startX = 38;
  const startY = 304;
  const rowHeight = cardHeight + 48;
  const width = startX * 2 + columns * cardWidth + (columns - 1) * gap;
  const main = stackDeckEntries(deck.main_deck);
  const rush = stackDeckEntries(deck.rush_deck ?? []);
  const rushHeader = startY + Math.ceil(main.length / columns) * rowHeight + 10;
  const height = rushHeader + (rush.length ? 60 + Math.ceil(rush.length / columns) * rowHeight : 86) + 56;
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error(t("Canvas is unavailable.", "浏览器不支持生成卡组图", "เบราว์เซอร์ไม่รองรับการสร้างภาพเด็ค"));

  const context = drawing;
  context.scale(2, 2);
  context.fillStyle = "#e6eaf5";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#dbe1f0";
  cutPanel(context, width * .52, 222, width * .42, height - 222, width * .21);
  const palette = deckPalette(cardMap, main);
  const header = context.createLinearGradient(0, 0, width, 226);
  header.addColorStop(0, "#172144");
  header.addColorStop(.5, palette[0]?.attribute_color || "#343878");
  header.addColorStop(1, palette[1]?.attribute_color || "#171f38");
  context.fillStyle = header;
  context.fillRect(0, 0, width, 226);
  context.fillStyle = "#101626b8";
  context.fillRect(0, 0, width, 226);
  context.fillStyle = "#6070ad48";
  cutPanel(context, width * .42, 0, width * .26, 222, width * .11);
  cutPanel(context, width * .63, 0, width * .26, 222, width * .11);
  context.fillStyle = "#ffdc34";
  context.fillRect(0, 222, width, 4);
  try {
    const logo = await loadImage("/hra.svg");
    context.drawImage(logo, startX - 2, 12, 156, 69);
  } catch {
    context.font = `bold 19px ${font}`;
    context.fillText("HERO RUSH ARENA", startX, 52);
  }
  context.font = `bold 49px ${font}`;
  context.fillStyle = "#fff";
  const name = deckLabel(deck.name, locale) || t("Untitled deck", "未命名卡组", "เด็คไม่มีชื่อ");
  context.fillText(name, startX, 126, width - startX * 2 - (publicUrl ? 190 : 0));
  context.font = `18px ${font}`;
  context.fillStyle = "#e2e9ff";
  const created = deck.created_at ? new Date(deck.created_at) : null;
  const byline = [deck.author_nickname, created && Number.isFinite(created.getTime()) ? created.toLocaleDateString(locale) : null].filter(Boolean);
  if (byline.length) context.fillText(byline.join("  ·  "), startX, 159, width - startX * 2 - (publicUrl ? 190 : 0));
  const colors = palette.flatMap(card => card.attribute_name ? [attributeLabel(card.attribute_name, locale)] : []);
  if (colors.length) context.fillText(colors.join("  /  "), startX, 193);
  if (publicUrl) {
    drawQr(context, publicUrl, width - startX - 164, 22);
    context.textAlign = "center";
    context.font = `bold 14px ${font}`;
    context.fillStyle = "#fff";
    context.fillText(t("Scan for deck details", "扫码查看卡组详情", "สแกนเพื่อดูรายละเอียดเด็ค"), width - startX - 82, 206, 210);
    context.textAlign = "left";
  }

  function section(label: string, y: number) {
    context.fillStyle = "#26345d";
    cutPanel(context, startX, y, width - startX * 2, 42, 14);
    context.fillStyle = "#ffdc34";
    cutPanel(context, startX, y, 28, 42, 14);
    context.fillStyle = "#fff";
    context.font = `bold 21px ${font}`;
    context.fillText(label, startX + 36, y + 28);
  }

  async function drawStack(entry: DeckEntry, index: number, top: number) {
    const card = entryFace(cardMap,entry);
    const x = startX + (index % columns) * (cardWidth + gap);
    const y = top + Math.floor(index / columns) * rowHeight;
    context.fillStyle = "#f7f8ff";
    context.fillRect(x, y, cardWidth, cardHeight + 31);
    const print = card && await drawPrint(context, card, face, x, y);
    if (!print) {
      context.fillStyle = "#e7e5e4";
      context.fillRect(x, y, cardWidth, cardHeight);
      context.fillStyle = "#1c1917";
      context.font = `bold 13px ${font}`;
      context.fillText(entry.card_no, x + 8, y + 64, cardWidth - 16);
    }
    if (card && !print) drawSummary(context, card, face, x, y);
    context.fillStyle = "#1b2948";
    context.font = `bold 12px ${font}`;
    context.fillText(entry.card_no, x + 7, y + cardHeight + 21, cardWidth - 47);
    context.fillStyle = "#ffdc34";
    cutPanel(context, x + cardWidth - 44, y + cardHeight + 3, 42, 25, 7);
    context.fillStyle = "#141827";
    context.font = `bold 16px ${font}`;
    context.fillText(`×${entry.count}`, x + cardWidth - 33, y + cardHeight + 22, 28);
  }

  const count = main.reduce((sum, entry) => sum + entry.count, 0);
  section(t(`Main deck · ${count} ${count === 1 ? "card" : "cards"}`, `主卡组 ${count} 张`, `เด็คหลัก ${count} ใบ`), 248);
  const rushCount = rush.reduce((sum, entry) => sum + entry.count, 0);
  section(t(`Rush Points${rushCount ? ` · ${rushCount}` : ""}`, `冲击卡${rushCount ? ` ${rushCount} 张` : ""}`, `รัชพอยต์${rushCount ? ` · ${rushCount}` : ""}`), rushHeader);
  if (!rush.length) {
    context.fillStyle = "#35415a";
    context.font = `16px ${font}`;
    context.fillText(t("Automatic selection", "自动配置冲击卡", "เลือกรัชพอยต์อัตโนมัติ"), startX, rushHeader + 72);
  }
  context.fillStyle = "#35415a";
  context.font = `bold 13px ${font}`;
  context.fillText("HERO RUSH ARENA", startX, height - 21);

  await Promise.all([...main.map((entry, index) => drawStack(entry, index, startY)),
    ...rush.map((entry, index) => drawStack(entry, index, rushHeader + 60))]);

  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error(t("Deck image export failed.", "卡组图生成失败", "สร้างภาพเด็คไม่สำเร็จ"))),
    "image/png",
  ));
}
