import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThinkingTime } from "../components/battle-v2/ThinkingTime";
import { LocaleProvider } from "../i18n/locale";
import type { SessionClock } from "../battle-v2/onlineBattleV2Session";

describe("ranked action countdown", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it.each([
    ["zh", "超时判负"], ["en", "Timeout loses"], ["th", "หมดเวลาถือว่าแพ้"],
  ])("shows a localized remaining budget only for the acting seat in %s", (locale, warning) => {
    vi.stubGlobal("localStorage", { getItem: () => locale });
    vi.useFakeTimers();
    const clock: SessionClock = { elapsedMs: [81_000, 52_000], running: 0, actionRemainingMs: 16_000, receivedAt: performance.now() };
    const render = (seat: 0 | 1) => renderToStaticMarkup(<LocaleProvider><ThinkingTime clock={clock} seat={seat} /></LocaleProvider>);
    expect(render(0)).toContain(warning);
    expect(render(0)).toContain("00:16");
    expect(render(1)).toContain("00:52");
    expect(render(1)).not.toContain(warning);
    vi.advanceTimersByTime(1_050);
    expect(render(0)).toContain("00:15");
    expect(render(0)).toContain("text-red-600");
    vi.advanceTimersByTime(30_000);
    expect(render(0)).toContain("00:00");
  });
});
