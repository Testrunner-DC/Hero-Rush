import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const [protocol, projection, policy, room, coordinator, page, environment] = await Promise.all([
  readFile(resolve(root, "packages/protocol/src/v2/messages.ts"), "utf8"),
  readFile(resolve(root, "packages/game-core/src/v2/projection.ts"), "utf8"),
  readFile(resolve(root, "server/src/access/receiverPolicyV2.ts"), "utf8"),
  readFile(resolve(root, "server/src/game/MatchRoomV2.ts"), "utf8"),
  readFile(resolve(root, "server/src/matchmaking/MatchCoordinatorV2.ts"), "utf8"),
  readFile(resolve(root, "src/pages/ObservePage.tsx"), "utf8"),
  readFile(resolve(root, ".env.example"), "utf8"),
]);
const observeRequest = protocol.match(/type: z\.literal\("OBSERVE_MATCH_V2"\)[\s\S]*?\}\),/u)?.[0] ?? "";
const checks = [
  ["客户端不能自报观战视角", observeRequest.length > 0 && !observeRequest.includes("viewpoint")],
  ["公开与特权投影在核心分离", projection.includes("projectObserverBattleViewV2") && projection.includes('viewer === "referee" || viewer === "admin"')],
  ["公开投影裁剪双方隐藏区", projection.includes("hiddenViewer") && projection.includes("pendingDecision: privileged")],
  ["参与者不能绕过席位", policy.includes("participantUserIds.includes(input.userId)")],
  ["公开观战默认显式开关", policy.includes('BATTLE_PUBLIC_SPECTATING === "true"') && environment.includes("BATTLE_PUBLIC_SPECTATING=false")],
  ["私人房不可公开", policy.includes('input.matchMode !== "private"')],
  ["公开观战事件经过公共过滤", room.includes('observer.viewpoint === "public" ? publicReplayEventsV2')],
  ["玩家消息按席位过滤隐藏事件", room.includes("events: playerEventsV2(events, seat, this.state)")],
  ["协调器而非客户端选择视角", coordinator.includes("receiverPolicy.liveObserverViewpoint")],
  ["观战页面只发送 matchId", page.includes('type: "OBSERVE_MATCH_V2"') && !page.includes("viewpoint:" )],
];
const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (failed.length) {
  console.error(`Receiver permission contract failed: ${failed.map(([name]) => name).join("；")}`);
  process.exitCode = 2;
} else console.log(`Receiver permission contract passed: ${checks.length}/${checks.length}`);
