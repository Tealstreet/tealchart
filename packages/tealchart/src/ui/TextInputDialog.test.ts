// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { TextInputDialog } from './TextInputDialog';

describe('TextInputDialog', () => {
  const dialog = new TextInputDialog();

  afterEach(() => {
    dialog.close();
    dialog.unmount();
  });

  function open(selectDefaultValue?: boolean): HTMLInputElement {
    dialog.mount(document.body);
    void dialog.request({ title: 'Custom interval', defaultValue: '45m', selectDefaultValue });
    return document.querySelector<HTMLInputElement>('input[aria-label="Custom interval"]')!;
  }

  it('selects the default text when asked, so typing replaces it', () => {
    const input = open(true);

    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
  });

  it('leaves the caret after the default text otherwise', () => {
    const input = open();

    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
  });
});
