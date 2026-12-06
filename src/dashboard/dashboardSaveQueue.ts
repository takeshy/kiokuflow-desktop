/** Debounced dashboard writes share one queue with explicit saves before navigation. */
export function createDashboardSaveQueue() {
  let pending: (() => Promise<void>) | null = null;
  let writing: Promise<void> | null = null;

  async function flush(flushWidgetFiles?: () => Promise<void> | void) {
    for (;;) {
      // A file selection can start while the previous dashboard write is in flight.
      if (flushWidgetFiles) await flushWidgetFiles();
      if (!pending && !writing) return;
      if (!writing && pending) {
        const save = pending;
        pending = null;
        writing = Promise.resolve().then(save).finally(() => { writing = null; });
      }
      await writing;
    }
  }

  function schedule(write: () => Promise<void>, delay: number, onError: (error: unknown) => void) {
    let current = true;
    const save = async () => {
      try {
        await write();
      } catch (error) {
        if (!current || pending) return;
        pending = save;
        throw error;
      }
    };
    pending = save;
    const timer = setTimeout(() => { void flush().catch(onError); }, delay);
    return () => {
      current = false;
      clearTimeout(timer);
      if (pending === save) pending = null;
    };
  }

  return { schedule, flush };
}
