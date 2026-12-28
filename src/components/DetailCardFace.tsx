import type { Card } from "@hero-rush/game-core/card";
import LocalizedCardFace from "./LocalizedCardFace";

type Props = { card: Card; frame: string; loading?: "lazy" };

export default function DetailCardFace({ card, frame, loading }: Props) {
  return <div className={frame}>
    <LocalizedCardFace card={card} intent="detail" loading={loading} />
  </div>;
}
