import type { OpenSheet } from '@entities/sheet/store/openSheet';

export function whenSaved(sheet: OpenSheet): Promise<boolean> {
  return new Promise((resolve) => {
    let unsubscribe: (() => void) | null = null;
    const check = () => {
      const { pending, offline } = sheet.getView();
      if (pending > 0 && !offline) return false;
      unsubscribe?.();
      resolve(pending === 0);
      return true;
    };
    if (check()) return;
    unsubscribe = sheet.subscribe(check);
  });
}
