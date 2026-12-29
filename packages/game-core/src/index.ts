/** V2 对战核心公共出口：浏览器和权威服务端共用。 */
export type { Card, CardDatabase, Deck, DeckEntry } from "./types/card";
export { battleDistanceV2, battleNumbersV2 } from "./v2/battleNumbers";
export * from "./v2/index";
