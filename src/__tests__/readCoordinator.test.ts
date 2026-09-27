import { describe, expect, it } from "vitest";
import { coordinateReadV1, resetReadCoordinatorForTests } from "../transport/readCoordinator";
import { stablePlatformCommandId } from "../transport/supabase/platformCommand";

describe("P6 transport governance", () => {
  it("coalesces concurrent reads and applies a bounded retry", async () => {
    resetReadCoordinatorForTests();
    let calls = 0;
    const operation = async () => {
      calls += 1;
      if (calls === 1) throw new Error("transient");
      return "ok";
    };
    const first = coordinateReadV1("same-read", operation, { retries: 1, timeoutMs: 100 });
    const second = coordinateReadV1("same-read", operation, { retries: 1, timeoutMs: 100 });
    expect(first).toBe(second);
    await expect(first).resolves.toBe("ok");
    expect(calls).toBe(2);
  });

  it("derives a stable UUID for explicitly retried migration writes", async () => {
    const first = await stablePlatformCommandId("same logical write");
    const second = await stablePlatformCommandId("same logical write");
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
