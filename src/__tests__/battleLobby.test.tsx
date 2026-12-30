import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChangeLogProvider } from "../components/ChangeLog";
import BattlePageV2 from "../pages/BattlePageV2";
import BattleSandboxPageV2 from "../pages/BattleSandboxPageV2";
import { LocaleProvider } from "../i18n/locale";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { initialOnlineBattleStateV2 } from "../battle-v2/onlineBattleV2State";

const online = { status: "connected", opponentConnected: true, battle: initialOnlineBattleStateV2 };
vi.mock("../hooks/useOnlineBattleV2", () => ({ useOnlineBattleV2: () => online }));
vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ user: null, isLoading: false }) }));
vi.mock("../components/battle-v2/BattleScreenV2", () => ({ default: () => <main>Board</main> }));
vi.mock("../hooks/useSandboxBattleV2", () => ({
  useSandboxBattleV2: () => ({
    status: "ready", view: null, invariantIssues: ["private detail"], logs: [],
    lastError: "STALE_REVISION：命令基于过期状态",
  }),
}));

const db: CardDatabase = { cards: [], attributes: {}, rarities: {}, total_cards: 0, total_variants: 0, packages: [], card_groups: {} };
const player = { name: "Player", deckName: "SD01 现实 预组", deck: Array(50).fill("x"), rushDeck: Array(9).fill("y") };
function render(practice = false) {
  const state = { source: "battle-lobby", seed: "private-seed", players: [player, player] };
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[{ pathname: "/battle", state }]}>
      <LocaleProvider><ChangeLogProvider owner="guest">
        {practice ? <BattleSandboxPageV2 db={db} /> : <BattlePageV2 db={db} savedDecks={[]} cardMap={new Map()} />}
      </ChangeLogProvider></LocaleProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  online.status = "connected";
  online.battle = initialOnlineBattleStateV2;
  vi.unstubAllGlobals();
});

describe("player-facing battle lobby", () => {
  it.each([
    ["en", "Resume here", "Victory", "Defeat", "Concession", "Connection timed out"],
    ["zh", "在此窗口恢复", "胜利", "战败", "投降", "断线超时"],
    ["th", "กลับเข้าเกมในหน้าต่างนี้", "ชนะ", "แพ้", "ยอมแพ้", "หมดเวลาเชื่อมต่อ"],
  ])("shows takeover controls and completion notices in %s", (locale, resume, win, loss, concede, expired) => {
    vi.stubGlobal("localStorage", { getItem: () => locale });
    online.status = "replaced";
    expect(render()).toContain(resume);
    online.status = "ended";
    online.battle = { ...initialOnlineBattleStateV2, seat: 1, result: { winner: 0, reason: "surrender" } };
    const result = render();
    expect(result).toContain(loss);
    expect(result).toContain('data-result="loss"');
    expect(result).toContain(concede);
    expect(result).not.toContain("Board");
    online.battle = { ...online.battle, result: { winner: 1, reason: "disconnect_timeout" } };
    expect(render()).toContain(win);
    expect(render()).toContain('data-result="win"');
    expect(render()).toContain(expired);
  });

  it.each([
    ["en", "Practice", "Stay here", "Choose again"],
    ["zh", "练习", "留在此页", "重新选择"],
    ["th", "ฝึกเล่น", "โปรดรอที่หน้านี้", "โปรดเลือกใหม่"],
  ])("shows guidance only when needed in %s", (locale, practice, reconnect, invalidMove) => {
    vi.stubGlobal("localStorage", { getItem: () => locale });
    const lobby = render();
    expect(lobby).toContain("<h1>");
    expect(lobby).toContain('class="hra-duel"');
    expect(lobby).not.toContain('href="/"');
    expect(lobby).toContain(practice);
    expect(lobby).not.toContain("hra-site-footer");
    expect(lobby).not.toMatch(/href="\/(terms|privacy)"|>教学<|>Tutorial<|>สอนเล่น</);
    expect(lobby).not.toMatch(/role="status"|V2|连接|Connected|เชื่อมต่อ|服务器|server|快照|SANDBOX/i);
    online.status = "reconnecting";
    expect(render()).toContain(reconnect);
    const sandbox = render(true);
    expect(sandbox).toContain(invalidMove);
    expect(sandbox).not.toContain("hra-site-footer");
    expect(sandbox).not.toMatch(/private detail|private-seed|STALE_REVISION|命令|状态哈希|state hash|Diagnostics|GM 面板|แผง GM/);
  });
});
