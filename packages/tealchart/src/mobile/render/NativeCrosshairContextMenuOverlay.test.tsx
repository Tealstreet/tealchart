import type { ReactElement, ReactNode } from 'react';

import React from 'react';

import { Pressable, Text, View } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

import {
  NativeCrosshairContextMenuOverlayImpl,
  resolveNativeContextMenuOverlayLayout,
  resolveNativeHostContentPlacement,
} from './NativeCrosshairContextMenuOverlay';

interface TestElementProps {
  accessibilityState?: unknown;
  children?: ReactNode;
  disabled?: boolean;
  onPress?: (event?: { stopPropagation?: () => void }) => void;
  style?: unknown;
}

type TestElement = ReactElement<TestElementProps>;

function walkElements(node: ReactNode, visitor: (element: TestElement) => void): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visitor);
    return;
  }
  if (typeof node !== 'object' || !('props' in node)) return;

  const element = node as TestElement;
  visitor(element);
  walkElements(element.props.children as ReactNode, visitor);
}

function collectElementsByType(root: ReactNode, type: unknown): TestElement[] {
  const elements: TestElement[] = [];
  walkElements(root, (element) => {
    if (element.type === type) elements.push(element);
  });
  return elements;
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
}

describe('NativeCrosshairContextMenuOverlay', () => {
  it('clamps the menu inside the native chart viewport', () => {
    expect(
      resolveNativeContextMenuOverlayLayout({
        anchorX: 360,
        anchorY: 430,
        dimensions: { width: 390, height: 480 },
        items: [
          { position: 'top', text: 'One', click: vi.fn() },
          { position: 'top', text: 'Two', click: vi.fn() },
          { position: 'top', text: 'Three', click: vi.fn() },
          { position: 'top', text: 'Four', click: vi.fn() },
          { position: 'top', text: 'Five', click: vi.fn() },
        ],
        itemCount: 5,
      }),
    ).toEqual({ left: 172, top: 292, width: 176 });
  });

  it('renders callback items and closes after enabled item press', () => {
    const click = vi.fn();
    const close = vi.fn();
    const overlay = NativeCrosshairContextMenuOverlayImpl({
      backgroundColor: '#131722',
      dimensions: { width: 390, height: 480 },
      menu: {
        anchorX: 300,
        anchorY: 100,
        items: [
          { position: 'top', text: 'Conditional Buy', click },
          { position: 'top', text: 'Disabled', click: vi.fn(), enabled: false },
        ],
      },
      onClose: close,
      renderOptions: { gridColor: '#363a45' },
      textColor: '#d1d4dc',
    });
    const pressables = collectElementsByType(overlay, Pressable);
    const views = collectElementsByType(overlay, View);
    const texts = collectElementsByType(overlay, Text);

    expect(flattenStyle(views[0].props.style)).toEqual(
      expect.objectContaining({
        backgroundColor: '#20232d',
        borderColor: '#363a45',
        left: 112,
        width: 176,
      }),
    );
    expect(texts.map((text) => text.props.children)).toEqual(['Conditional Buy', 'Disabled']);
    pressables[1].props.onPress?.({ stopPropagation: vi.fn() });
    expect(click).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(pressables[2].props.disabled).toBe(true);
    expect(pressables[2].props.accessibilityState).toEqual({ disabled: true });
  });

  it('names an order line menu for screen readers and reads each item by its text', () => {
    const overlay = NativeCrosshairContextMenuOverlayImpl({
      backgroundColor: '#131722',
      dimensions: { width: 390, height: 480 },
      menu: {
        accessibilityLabel: 'Order actions',
        anchorX: 120,
        anchorY: 100,
        items: [{ position: 'top', text: 'Chase this order', click: vi.fn() }],
        orderLineId: 'order_1',
      },
      onClose: vi.fn(),
      renderOptions: { gridColor: '#363a45' },
      textColor: '#d1d4dc',
    });
    const menu = collectElementsByType(overlay, View)[0].props as Record<string, unknown>;
    expect(menu).toEqual(
      expect.objectContaining({
        accessibilityLabel: 'Order actions',
        accessibilityRole: 'menu',
        accessibilityViewIsModal: true,
      }),
    );
    const item = collectElementsByType(overlay, Pressable)[1].props as Record<string, unknown>;
    expect(item).toEqual(
      expect.objectContaining({ accessibilityLabel: 'Chase this order', accessibilityRole: 'menuitem' }),
    );
  });
});

describe('NativeCrosshairContextMenuOverlay host content', () => {
  it('clamps measured host content inside the native chart viewport', () => {
    expect(
      resolveNativeHostContentPlacement({
        anchorX: 380,
        anchorY: 470,
        contentHeight: 118,
        contentWidth: 228,
        dimensions: { width: 390, height: 480 },
      }),
    ).toEqual({ left: 140, top: 354 });
    expect(
      resolveNativeHostContentPlacement({
        anchorX: 30,
        anchorY: 20,
        contentHeight: 118,
        contentWidth: 228,
        dimensions: { width: 390, height: 480 },
      }),
    ).toEqual({ left: 8, top: 8 });
  });

  it('renders host content in place of the item list, grown leftward from the anchor', () => {
    const overlay = NativeCrosshairContextMenuOverlayImpl({
      backgroundColor: '#131722',
      dimensions: { width: 390, height: 480 },
      menu: {
        anchorX: 300,
        anchorY: 100,
        content: React.createElement(Text, null, 'Quick order'),
        items: [],
      },
      onClose: vi.fn(),
      renderOptions: { gridColor: '#363a45' },
      textColor: '#d1d4dc',
    });
    const views = collectElementsByType(overlay, View);
    const style = flattenStyle(views[0].props.style);
    const texts = collectElementsByType(overlay, Text);

    expect(style.left).toBe(60);
    expect(style.top).toBe(67);
    expect(style.width).toBeUndefined();
    expect(style.right).toBeUndefined();
    expect(texts.map((text) => text.props.children)).toContain('Quick order');
  });

  // The backdrop is a Pressable, so handing it `onClose` directly would pass a
  // gesture event where the close options go.
  it('dismisses with no arguments so close options cannot come from a press event', () => {
    const onClose = vi.fn();
    const overlay = NativeCrosshairContextMenuOverlayImpl({
      backgroundColor: '#131722',
      dimensions: { width: 390, height: 480 },
      menu: {
        anchorX: 300,
        anchorY: 100,
        content: React.createElement(Text, null, 'Quick order'),
        items: [],
      },
      onClose,
      renderOptions: { gridColor: '#363a45' },
      textColor: '#d1d4dc',
    });
    const backdrop = collectElementsByType(overlay, Pressable)[0];

    backdrop.props.onPress?.({ nativeEvent: { locationX: 1 } } as never);

    expect(onClose).toHaveBeenCalledWith();
  });

  it('uses host content size hints before native layout measurement arrives', () => {
    const overlay = NativeCrosshairContextMenuOverlayImpl({
      backgroundColor: '#131722',
      dimensions: { width: 390, height: 480 },
      menu: {
        anchorX: 300,
        anchorY: 100,
        content: React.createElement(Text, null, 'Quick order'),
        contentHeight: 64,
        contentWidth: 258,
        items: [],
      },
      onClose: vi.fn(),
      renderOptions: { gridColor: '#363a45' },
      textColor: '#d1d4dc',
    });
    const views = collectElementsByType(overlay, View);
    const style = flattenStyle(views[0].props.style);

    expect(style.left).toBe(30);
    expect(style.top).toBe(68);
  });
});
