export function publicDeckPath(source: string, id: string, image = false) {
  return `/plaza/${source}/${encodeURIComponent(id)}${image ? "?image=1" : ""}`;
}
