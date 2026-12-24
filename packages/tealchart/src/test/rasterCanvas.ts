import type { Canvas } from '@napi-rs/canvas';

import { createCanvas } from '@napi-rs/canvas';
import { vi } from 'vitest';

/** Real raster contexts, so Konva's hit canvas answers which shape owns a point. */
export function installRasterCanvas(): void {
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (
      this: HTMLCanvasElement,
      value: number,
    ) {
      descriptor.set!.call(this, value);
      const raster = backing.get(this);
      if (raster) raster[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) backing.set(this, createCanvas(this.width || 1, this.height || 1));
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
}
