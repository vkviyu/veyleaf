import type { OriginalPageAPI, OriginalPageState } from '../../contracts/original-page';

export function originalPageFixture() {
  const listeners = new Set<(state: OriginalPageState) => void>();
  const opened: { id: string; url: string }[] = [];
  const closed: string[] = [];
  const actions: string[] = [];
  const api: OriginalPageAPI = {
    open: async (id, url) => {
      opened.push({ id, url });
    },
    resize: async () => {},
    action: async (_id, action) => {
      actions.push(action);
    },
    close: async (id) => {
      closed.push(id);
    },
    onState: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    api,
    opened,
    closed,
    actions,
    listeners,
    emit: (state: OriginalPageState) => listeners.forEach((listener) => listener(state)),
  };
}
