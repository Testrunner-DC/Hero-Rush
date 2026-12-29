import { useLayoutEffect, useRef, useState } from "react";
import type { RecordRow } from "../../features/battle/presentation/battleRecord";

const recent = 24;
const batch = 48;

// Only numeric positions survive closing the mobile panel. Released events
// don't keep cards or text alive, even when their details were expanded.
export function createLogPosition() {
  const ids = new WeakMap<object, number[]>();
  let last = 0;
  return {
    key(row: RecordRow) {
      const event = row.main.event;
      const group = ids.get(event) ?? [];
      if (!group[row.occurrence]) {
        group[row.occurrence] = ++last;
        ids.set(event, group);
      }
      return group[row.occurrence];
    },
    anchor: undefined as number | undefined,
    offset: 0,
    first: undefined as number | undefined,
    expanded: new Set<number>(),
  };
}

export function useRecordWindow(rows: RecordRow[], position: ReturnType<typeof createLogPosition>) {
  const ref = useRef<HTMLOListElement>(null);
  const [following, setFollowing] = useState(position.anchor == null);
  const [size, setSize] = useState(recent);
  const [first, setFirst] = useState(position.first);
  const start = following ? Math.max(0, rows.length - size)
    : Math.max(0, rows.findIndex(row => position.key(row) === first));
  const visible = rows.slice(start);
  const latest = () => {
    position.first = position.anchor = undefined;
    setFollowing(true);
    setFirst(undefined);
    setSize(recent);
  };

  useLayoutEffect(() => {
    const el = ref.current!;
    const keys = new Set(rows.map(position.key));
    for (const key of position.expanded) if (!keys.has(key)) position.expanded.delete(key);
    const restore = () => {
      if (following) {
        if (start && el.clientHeight && el.scrollHeight <= el.clientHeight) setSize(n => n + recent);
        el.scrollTop = el.scrollHeight;
      } else {
        const row = el.querySelector<HTMLElement>('[data-entry="' + position.anchor + '"]');
        el.scrollTop = row ? row.offsetTop + position.offset : 0;
      }
    };
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(el);
    return () => observer.disconnect();
  }, [rows, following, start, position]);

  function onScroll() {
    const el = ref.current!;
    if (el.scrollHeight - el.clientHeight - el.scrollTop <= 3) {
      if (!following) latest();
      return;
    }
    const anchor = Array.from(el.children).find(child => {
      const item = child as HTMLElement;
      return item.offsetTop + item.offsetHeight > el.scrollTop;
    }) as HTMLElement | undefined;
    if (!anchor || !visible.length) return;
    position.anchor = Number(anchor.dataset.entry);
    position.offset = el.scrollTop - anchor.offsetTop;
    const index = el.scrollTop < 48 ? Math.max(0, start - batch) : start;
    position.first = position.key(rows[index]);
    setFirst(position.first);
    setFollowing(false);
  }
  return { ref, visible, following, latest, onScroll };
}
