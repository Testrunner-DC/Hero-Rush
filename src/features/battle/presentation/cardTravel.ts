import { impactProfile } from "./impactProfile";
import type { Stop, travelPlan } from "./travelPlan";

// Viewport coordinates keep paths accurate across the scaled battlefield and
// unscaled hand. Never move the hit area or retain a reference to a game card.
export function delta(start: DOMRect, end: DOMRect) {
  return { x: start.left - end.left + (start.width - end.width) / 2,
    y: start.top - end.top + (start.height - end.height) / 2 };
}

export function shuffle(deck: HTMLImageElement, delay = 0) {
  // Leave a visible bottom packet behind while the top packets interleave.
  const stack = deck.closest<HTMLElement>("[data-pile=deck]");
  if (stack) {
    stack.classList.add("hra-cutting");
    stack.style.setProperty("--cut-delay", delay + "ms");
    stack.style.setProperty("--cut-back", `url(${JSON.stringify(deck.currentSrc || deck.src)})`);
  }
  const cut = deck.animate([
    { translate: "0 0", rotate: "0deg", easing: "cubic-bezier(.24,0,.14,1)" },
    { translate: "-112% -28%", rotate: "-10deg", scale:"1.08", offset: .24 },
    { translate: "-107% -29%", rotate: "-9deg", scale:"1.08", offset: .31, easing:"ease-in" },
    { translate: "0 0", rotate: "0deg", scale:".98", offset: .44 },
    { translate: "0 0", rotate: "0deg", scale:"1", offset: .52, easing:"ease-out" },
    { translate: "-77% -18%", rotate: "-5deg", scale:"1.05", offset: .72, easing:"ease-in" },
    { translate: "0 0", rotate: "0deg", scale:".97", offset: .87 },
    { translate: "0 0", rotate: "0deg", scale:"1" },
  ], { delay, duration: 640 });
  const clear = () => {
    stack?.classList.remove("hra-cutting");
    stack?.style.removeProperty("--cut-delay");
    stack?.style.removeProperty("--cut-back");
  };
  cut.finished.then(clear, clear);
  return cut;
}

// Cancel the whole beat when the seat, match or motion preference changes.
export function trackMotion(animations: Animation[]) {
  const stop = () => {
    for (const animation of animations) animation.cancel();
    document.removeEventListener("visibilitychange", stop);
  };
  document.addEventListener("visibilitychange", stop);
  void Promise.allSettled(animations.map(a => a.finished)).then(stop);
  return stop;
}

type Plan = ReturnType<typeof travelPlan>;

export function deckAnchor(board:Element,seat:number,kind:"deck"|"rush"){
  return board.closest(".hra-match")?.querySelector<HTMLElement>(
    `article[data-seat="${seat}"] [data-pile="${kind}"], [data-deck-seat="${seat}"] [data-pile="${kind}"]`);
}

// Only paint into the existing, non-interactive feedback layer. Coordinates
// are divided by the stage scale once, so the path also works on phones.
export function playTravel(layer: HTMLElement, plan: Plan, back: string|((seat:0|1)=>string), lite = false) {
  const board = layer.parentElement;
  if (!board || !layer.animate || (!plan.flights.length && !plan.shuffles.length)) return;
  const bounds = layer.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const layerWidth = layer.clientWidth, layerHeight = layer.clientHeight;
  const scale = layerWidth / bounds.width;
  const rects = new Map<HTMLElement, DOMRect>();
  function measure(node: HTMLElement) {
    const cached = rects.get(node);
    if (cached) return cached;
    const rect = node.getBoundingClientRect();
    rects.set(node, rect);
    return rect;
  }
  const cards = new Map(Array.from(board.querySelectorAll<HTMLElement>("article [data-card-id]"),
    element => [element.dataset.cardId, element] as const));
  function anchor(stop: Stop) {
    if (stop.area === "opening") return board;
    const side = board?.querySelector<HTMLElement>(`article[data-seat="${stop.seat}"]`);
    const tile = stop.id && cards.get(stop.id);
    if (tile) return tile;
    if (stop.area === "hand") return side?.querySelector<HTMLElement>("[data-hand-edge]");
    if(stop.area==="deck")return deckAnchor(layer,stop.seat,"deck")?.querySelector("img");
    if (["retreat","void"].includes(stop.area)) {
      const pile = side?.querySelector<HTMLElement>(`[data-pile="${stop.area}"]`);
      return pile?.querySelector("img") ?? pile;
    }
    const zone = side?.querySelector<HTMLElement>(`[data-zone="${stop.area}"]`);
    return stop.area === "base" && !stop.id ? zone?.querySelector<HTMLElement>(":scope > div:last-child > :last-child") ?? zone : zone;
  }
  const animations: Animation[] = [];
  const sprites: HTMLElement[] = [];
  const batch = document.createDocumentFragment();
  const flights = lite && !plan.flights.some(flight => flight.from.area === "opening") ? plan.flights.slice(0, 2) : plan.flights;
  const baseDuration = lite ? 320 : 360;
  const arrivals: { flight: Plan["flights"][number]; contact: number }[] = [];
  const measured = flights.flatMap(flight => {
    // The instance has already landed in the next React tree. Looking it
    // up by ID here would make the origin identical to the destination.
    const start = anchor({ seat: flight.from.seat, area: flight.from.area, id: flight.from.host });
    const end = anchor(flight.to);
    const via = flight.via && anchor(flight.via);
    if (!start || !end) return [];
    return [{ flight, end, waypoint: via && measure(via), a: measure(start), b: measure(end) }];
  });
  for (const { flight, end, waypoint, a, b } of measured) {
    const { x, y } = delta(a,b);
    if (Math.hypot(x,y) < 5) continue;
    const face = end.querySelector<HTMLElement>("[data-card-face]");
    const publicImage = end instanceof HTMLImageElement ? end : face?.querySelector("img");
    const sprite = document.createElement("span");
    sprite.className = "hra-flight";
    if (flight.from.area === "opening") sprite.dataset.landing = "opening-hand";
    const width = Math.max(44, Math.min(120, b.width * scale, b.height * scale * .72));
    const center = delta(b,bounds);
    Object.assign(sprite.style, { width: width+"px", left: (layerWidth/2 + center.x*scale)+"px",
      top: (layerHeight/2 + center.y*scale)+"px" });
    // Only locally composed or compact faces need more than the image itself.
    if (!flight.back && face && publicImage && publicImage.dataset.cardAssetSource !== "placeholder" &&
        (publicImage.hasAttribute("data-art-only") || face.querySelector(".hr-compact-card"))) {
      sprite.append(face.cloneNode(true));
    } else {
      const img = document.createElement("img");
      img.alt = "";
      img.src = flight.back || !publicImage?.src || publicImage.dataset.cardAssetSource === "placeholder" ? (typeof back==="string"?back:back(flight.from.seat)) : publicImage.src;
      if (!flight.back && publicImage?.hasAttribute("data-art-only")) img.dataset.artOnly = "true";
      sprite.append(img);
    }
    batch.append(sprite);
    sprites.push(sprite);
    const impact = impactProfile(flight.power);
    const discard = flight.to.area === "retreat" && (flight.from.area === "deck" || flight.from.area === "hand");
    if (discard) sprite.dataset.landing = "discard";
    const duration = waypoint ? 480 : flight.to.area==="attached" ? 365 : discard ? 420 : impact?.flightMs ?? baseDuration;
    const timing = { duration, delay: flight.delay };
    const dx = x * scale, dy = y * scale;
    const strike = !["hand","deck","void","retreat"].includes(flight.to.area);
    const contact = strike ? .72 : .82;
    const tilt = dx > 0 ? -1 : 1;
    const lift = (lite ? 14 : Math.min(54, Math.hypot(dx, dy) * .18)) * (impact?.size ?? 1);
    if (impact) {
      sprite.dataset.impact = impact.tier;
      sprite.style.setProperty("--force", String(impact.size));
    }
    arrivals.push({ flight, contact: flight.delay + Math.round(duration * contact) });
    sprite.style.setProperty("--flight-ms", duration + "ms");
    sprite.style.setProperty("--flight-delay", flight.delay + "ms");
    if (strike && !lite) sprite.dataset.landing = "field";
    if (flight.to.area === "void" && !lite) sprite.dataset.landing = "void";
    if (flight.to.area==="attached") sprite.dataset.landing="attached";
    const bend = waypoint && delta(waypoint,b);
    if (bend) sprite.dataset.landing="payment";
    const key = (offset: number, progress: number, height: number, zoom: number, turn: number, opacity = 1): Keyframe => ({
      offset, translate: `${dx * (1-progress)}px ${dy * (1-progress)-height}px`,
      rotate: turn*tilt + "deg", scale: String(zoom), opacity,
    });
    // Lift, accelerate into the destination, hold two frames, then hand off to the live tile.
    animations.push(sprite.animate(discard ? [
      key(0, 0, 0, .95, 0, 0),
      key(.1, .015, 14, 1.14, -5),
      { ...key(.33, .22, 58, 1.28, -13), easing:"cubic-bezier(.53,0,.86,.52)" },
      key(contact, 1, 0, .93, 4),
      key(.9, 1, 0, 1, 0),
      key(1, 1, 0, 1, 0, 0),
    ] : [
      key(0, 0, 0, .84, 2, 0),
      key(.09, .025, lift*.24, 1, 5),
      bend ? { ...key(.39,.45,0,.7,0), translate: bend.x*scale+"px "+bend.y*scale+"px", easing:"ease-in" } :
        { ...key(.32, .18, lift, impact ? 1.05 + .4 * impact.weight : strike ? 1.26 : 1.07, impact ? 12 - 9*impact.weight : 9), easing: "cubic-bezier(.48,0,.85,.55)" },
      key(contact, 1, 0, strike ? .94 : 1, 0),
      key(contact+.08, 1, 0, strike ? .94 : 1, 0),
      key(.96, 1, 0, 1, 0),
      key(1, 1, 0, 1, 0, 0),
    ], timing));
    if (face && !flight.back) animations.push(face.animate([{opacity:0},{opacity:0,offset:contact},{opacity:1,offset:contact+.08},{opacity:1}],
      { ...timing, fill:"backwards" }));
  }
  layer.append(batch);
  for (const seat of plan.shuffles) {
    const deck = anchor({seat, area:"deck"});
    const lastDraw = Math.max(0, ...flights.filter(f => f.to.seat === seat && f.to.area === "hand").map(f => f.delay));
    if (deck instanceof HTMLImageElement) animations.push(shuffle(deck, lastDraw + (flights.length ? baseDuration : 0)));
  }
  const cleanup = trackMotion(animations);
  const remove = () => sprites.forEach(node => node.remove());
  const finished = Promise.allSettled(animations.map(a => a.finished)).then(remove);
  const contactAt = (seat: number, id?: string, zone?: string) =>
    arrivals.find(({flight:{to}}) => to.seat === seat && (id ? to.id === id : to.area === zone))?.contact;
  return { cancel: () => { cleanup(); remove(); }, finished, contactAt };
}
