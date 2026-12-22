/**
 * Картинки подложки: одна и та же картинка нужна плану, отчёту и миниатюре, а грузится она
 * асинхронно. Держим по одной на data URL и сообщаем подписчикам, когда она пришла, —
 * холст перерисовывается сам.
 */

const images = new Map<string, HTMLImageElement>();
const pending = new Set<string>();
const listeners = new Set<() => void>();

export function onUnderlayImage(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const notify = () => {
  for (const fn of listeners) fn();
};

/** Готовая картинка или null, пока она грузится. */
export function imageFor(src: string): HTMLImageElement | null {
  const hit = images.get(src);
  if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null;
  if (pending.has(src) || typeof Image === 'undefined') return null;
  pending.add(src);
  const image = new Image();
  image.decoding = 'async';
  image.onload = () => {
    pending.delete(src);
    images.set(src, image);
    notify();
  };
  image.onerror = () => {
    pending.delete(src);
    notify();
  };
  image.src = src;
  return null;
}
