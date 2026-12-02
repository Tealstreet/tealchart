/** The smallest touch target the chrome offers on a coarse pointer (GLYDE-484). */
export const TOUCH_TARGET_SIZE = 44;

export function isCoarsePointer(target: Window | null = typeof window === 'undefined' ? null : window): boolean {
  return target?.matchMedia?.('(pointer: coarse)').matches ?? false;
}

/**
 * Grows a small control's hit area to 44 px on a touch screen without changing
 * how it looks: an invisible child, placed by `placement`, takes the taps and
 * they reach the control as its own. A fine pointer keeps the drawn size.
 */
export function appendTouchHitArea(el: HTMLElement, placement: Partial<CSSStyleDeclaration>): HTMLElement | null {
  if (!isCoarsePointer(el.ownerDocument?.defaultView ?? null)) return null;
  const area = el.ownerDocument.createElement('span');
  area.setAttribute('data-tealchart-touch-hit-area', 'true');
  area.setAttribute('aria-hidden', 'true');
  Object.assign(area.style, {
    position: 'absolute',
    width: `${TOUCH_TARGET_SIZE}px`,
    height: `${TOUCH_TARGET_SIZE}px`,
    background: 'transparent',
    ...placement,
  });
  if (!el.style.position || el.style.position === 'static') el.style.position = 'relative';
  el.appendChild(area);
  return area;
}
