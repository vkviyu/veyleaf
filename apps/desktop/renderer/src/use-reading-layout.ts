import { useRef, useState } from 'react';
import type { LayoutMode } from '../../../../contracts/domain';

/** Layout is a local preference, independent of article navigation and note saves. */
export function useReadingLayout(onError: (error: unknown) => void) {
  const [mode, setMode] = useState<LayoutMode>('top');
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const pending = useRef<Promise<void>>(Promise.resolve());

  return {
    mode,
    saving,
    async restore() {
      const preference = await window.veyleaf.getLayout();
      setMode(preference.layout);
    },
    change(next: LayoutMode) {
      if (locked.current || next === mode) return;
      const previous = mode;
      locked.current = true;
      setSaving(true);
      setMode(next);
      pending.current = window.veyleaf
        .setLayout(next)
        .then(() => undefined)
        .catch((error: unknown) => {
          setMode(previous);
          onError(
            new Error(
              `布局未能保存，已恢复原布局。${error instanceof Error ? error.message : String(error)}`,
            ),
          );
        })
        .finally(() => {
          locked.current = false;
          setSaving(false);
        });
    },
    async flush() {
      await pending.current;
    },
  };
}
