import { useState, useCallback, useRef } from 'react';
import { startUndo } from '@/lib/undo';

/**
 * Like useState but every settled change (after `delay` ms of no further
 * edits, or on explicit commit) is pushed onto the global undo stack so the
 * floating undo button / Ctrl+Z can revert it — including plain typing.
 */
export function useUndoableState<T>(
  initial: T,
  label: string,
  delay = 900
): [T, (v: T) => void, () => void] {
  const [value, setValue] = useState<T>(initial);
  const pending = useRef<{ prev: T; timer: ReturnType<typeof setTimeout> | null }>({
    prev: initial,
    timer: null,
  });
  const current = useRef<T>(initial);
  current.current = value;

  const flush = useCallback(() => {
    const p = pending.current;
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
    }
    if (p.prev === current.current) return;
    const prev = p.prev;
    const next = current.current;
    const undo = startUndo(label);
    undo.addLocal(() => setValue(next), () => setValue(prev));
    undo.commit();
    p.prev = next;
  }, [label]);

  const set = useCallback(
    (v: T) => {
      setValue(v);
      const p = pending.current;
      if (p.timer) clearTimeout(p.timer);
      p.timer = setTimeout(flush, delay);
    },
    [flush, delay]
  );

  return [value, set, flush];
}
