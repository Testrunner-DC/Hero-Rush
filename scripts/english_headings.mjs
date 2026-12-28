// A printed line may group multiple bracketed keywords before the effect lines.
export function printedLines(effect) {
  return (effect ?? "").split(/\r?\n/).map(line => line.trim()).filter(Boolean).flatMap(line => {
    const prefix = line.match(/^(?:【[A-Z· ]+】\s*)+/)?.[0];
    if (!prefix) return [line];
    const keywords = Array.from(prefix.matchAll(/【([A-Z· ]+)】/g), m => m[1]);
    const tail = line.slice(prefix.length);
    return /^(TRIG|AUTO|ACTI|COUNTER·ACTI)【/.test(tail) ? [...keywords, tail] : keywords;
  });
}
