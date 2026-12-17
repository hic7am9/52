import { useSyncExternalStore, useCallback, useState } from 'react';
import { Undo2, Redo2, Loader2 } from 'lucide-react';
import { subscribeUndo, getCurrentUndo, getCurrentRedo, performUndo, performRedo } from '@/lib/undo';

export function UndoButton() {
  const entry = useSyncExternalStore(subscribeUndo, getCurrentUndo, getCurrentUndo);
  const redoEntry = useSyncExternalStore(subscribeUndo, getCurrentRedo, getCurrentRedo);
  const [busy, setBusy] = useState<'undo' | 'redo' | null>(null);
  const [failed, setFailed] = useState(false);

  const handleUndo = useCallback(async () => {
    if (!entry || busy) return;
    setBusy('undo');
    setFailed(false);
    const ok = await performUndo();
    setBusy(null);
    if (!ok) {
      setFailed(true);
      setTimeout(() => setFailed(false), 3000);
    }
  }, [entry, busy]);

  const handleRedo = useCallback(async () => {
    if (!redoEntry || busy) return;
    setBusy('redo');
    setFailed(false);
    const ok = await performRedo();
    setBusy(null);
    if (!ok) {
      setFailed(true);
      setTimeout(() => setFailed(false), 3000);
    }
  }, [redoEntry, busy]);

  return (
    <div
      className={`flex items-center gap-0.5 rounded-xl border transition-all ${
        failed
          ? 'bg-red-50 border-red-200 dark:bg-red-950/90 dark:border-red-800'
          : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700'
      }`}
      role="status"
      title={failed ? 'تعذر تنفيذ العملية، حاول مرة أخرى' : undefined}
    >
      <button
        onClick={handleUndo}
        disabled={!entry || busy !== null}
        className="flex items-center justify-center p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-30 disabled:cursor-not-allowed active:scale-95 disabled:active:scale-100"
        title={entry ? `تراجع: ${entry.label} (Ctrl+Z)` : 'لا توجد عمليات للتراجع'}
        aria-label="تراجع"
      >
        {busy === 'undo' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}
      </button>
      <button
        onClick={handleRedo}
        disabled={!redoEntry || busy !== null}
        className="flex items-center justify-center p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-30 disabled:cursor-not-allowed active:scale-95 disabled:active:scale-100"
        title={redoEntry ? `إعادة: ${redoEntry.label} (Ctrl+Y)` : 'لا توجد عمليات للإعادة'}
        aria-label="إعادة"
      >
        {busy === 'redo' ? <Loader2 size={14} className="animate-spin" /> : <Redo2 size={14} />}
      </button>
    </div>
  );
}
