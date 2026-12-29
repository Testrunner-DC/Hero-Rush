import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const environment=await readFile(resolve(root,".env.example"),"utf8");
// Assert serialized deliveries and preserved authority data, not which
// helper the room used or how the filtering calls were written.
const delivery = spawnSync(process.execPath, [
  resolve(root, "node_modules/vitest/vitest.mjs"), "run", "--passWithNoTests=false",
  "server/test/receiver-policy-v2.test.ts", "server/test/match-room-v2.test.ts",
  "server/test/mind-resonance-recovery-v2.test.ts", "server/test/v2-websocket.test.ts",
], { cwd: root, stdio: "inherit" });
if (delivery.error) throw delivery.error;
const checks = [
  ["默认关闭公开观战",environment.includes("BATTLE_PUBLIC_SPECTATING=false")],
  ["席位隐藏信息、服务端分配视角、参与者隔离、公开列表与私人邀请码",delivery.status===0],
];
const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (failed.length) {
  console.error(`Receiver permission contract failed: ${failed.map(([name]) => name).join("；")}`);
  process.exitCode = 2;
} else console.log(`Receiver permission contract passed: ${checks.length}/${checks.length}`);
