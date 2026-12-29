import type { BattleViewV2 } from "@hero-rush/game-core";
import { trackMotion } from "./cardTravel";

// A snapshot can award several points together. Animate the net change once,
// even when the same combat also produces a breach and a victory event.
export function playTimelineTravel(layer: HTMLElement, before: BattleViewV2, after: BattleViewV2,
  back: string|((seat:0|1)=>string), lite: boolean) {
  const animations: Animation[] = [];
  const sprites: HTMLElement[] = [];
  for (const seat of [0,1] as const) {
    const player = after.players?.[seat];
    if (!player?.timeline || !before.players?.[seat]?.timeline) continue;
    const count = player.timeline.length;
    const change = count - before.players[seat].timeline.length;
    if (!change) continue;
    const board = layer.parentElement?.querySelector('article[data-seat="'+seat+'"]');
    const deck = board?.querySelector('[data-pile="rush"]');
    const track = board?.querySelector('.hra-timeline-stack,[data-ui-contract$="timeline-stack"]');
    if (!deck || !track) continue;
    const bounds = layer.getBoundingClientRect();
    if (!bounds.width || !track.clientWidth) continue;
    const scale = layer.clientWidth / bounds.width;
    const center = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return { x:(rect.left + rect.width/2 - bounds.left)*scale, y:(rect.top + rect.height/2 - bounds.top)*scale };
    };
    const pile = center(deck.querySelector("img") ?? deck);
    const adding = change > 0;
    const amount = Math.abs(change);
    const duration = lite ? 220 : 365;
    const gap = lite ? 0 : 90;
    const turns = track.classList.contains("hra-timeline-stack") ? 0 : 90;
    const returning = player.rushDeckCount > before.players[seat].rushDeckCount;
    const insert = (node: HTMLElement, x: number, y: number) => {
      node.style.left = x + "px";
      node.style.top = y + "px";
      layer.append(node);
      sprites.push(node);
    };
    const stack = center(track);
    for (let i=0; i<(lite ? 1 : amount); i++) {
      const card = adding ? track.querySelector('[data-timeline-index="'+(count-amount+i)+'"]') : null;
      const slot = card ? center(card) : stack;
      const from = adding ? pile : slot;
      const to = adding ? slot : returning ? pile : { x:slot.x, y:slot.y+48 };
      const sprite = document.createElement("img");
      sprite.src = typeof back==="string"?back:back(seat);
      sprite.alt = "";
      sprite.className = "hra-flight";
      sprite.dataset.rushTravel = adding ? "gain" : "loss";
      sprite.style.width = "48px";
      insert(sprite,from.x,from.y);
      const x = to.x-from.x, y = to.y-from.y;
      const delay = i*gap;
      animations.push(sprite.animate([
        { translate:"0px 0px", rotate:(adding ? 0 : turns)+"deg", opacity:1, scale:1 },
        { translate:(x*.5-22)+"px "+(y*.5)+"px", rotate:(turns*.5-12)+"deg", opacity:1, scale:1.22, offset:.48 },
        { translate:x+"px "+y+"px", rotate:(adding ? turns : 0)+"deg", opacity:adding ? 1 : 0, scale:adding ? 1 : .75 },
      ],{duration, delay, easing:"cubic-bezier(.28,.08,.15,1)"}));
      if (card) animations.push(card.animate([{opacity:0},{opacity:1}],{duration:75,delay:delay+duration-60,fill:"backwards"}));
    }
    const badge = document.createElement("b");
    badge.dataset.timelineShift = adding ? "gain" : "loss";
    badge.textContent = (adding ? "+" : "−") + amount;
    insert(badge,stack.x,stack.y);
    animations.push(badge.animate([
      {opacity:0,scale:1.6},{opacity:1,scale:1,offset:.15},{opacity:1,scale:1,offset:.72},
      {opacity:0,translate:"0 "+(adding ? -15 : 15)+"px"},
    ],{duration:lite ? 410 : 610,delay:adding ? duration-65+(amount-1)*gap : 0,fill:"backwards"}));
  }
  if (!animations.length) return;
  const cancel = trackMotion(animations);
  const finished = Promise.allSettled(animations.map(a => a.finished)).then(() => sprites.forEach(s => s.remove()));
  return { cancel, finished };
}
