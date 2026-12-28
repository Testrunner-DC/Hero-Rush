import shared from "./reprints.json";

const canonical: ReadonlyMap<string, string> = new Map(Object.entries(shared));
/** Printed IDs stay in the state, replay, asset catalog and deck. Only the effect lookup is shared. */
export function effectNumberV2(cardNo: string): string {
  return canonical.get(cardNo) ?? cardNo;
}
