import { createContext, useContext } from "react";
import type { FieldZoneV2, PlayerIndex } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";

export const GmLanding = createContext<{ actor: PlayerIndex; place: (zone: FieldZoneV2) => void } | null>(null);

export function LandingButton({ seat, zone }: { seat: PlayerIndex; zone: FieldZoneV2 }) {
  const pick = useContext(GmLanding);
  const { t } = useLocale();
  if (pick?.actor !== seat) return null;
  return <button type="button" data-gm-land={zone} onClick={() => pick.place(zone)}
    className="absolute inset-1 z-[71] rounded-lg border-2 border-dashed border-emerald-700 bg-emerald-50/95 text-xs font-bold text-emerald-900">
    {t("Place", "放置", "วาง")} ＋
  </button>;
}
