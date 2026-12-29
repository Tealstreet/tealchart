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

  it('treats empty text as a cancel, unless the request checks its text', async () => {
    dialog.mount(document.body);
    const submitEmpty = () => document.querySelector('form')!.requestSubmit();
    const unchecked = dialog.request({ title: 'Layout name' });
    submitEmpty();
    expect(await unchecked).toBeNull();

    void dialog.request({ title: 'Custom interval', validate: (value) => (value ? null : 'Type something') });
    submitEmpty();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Type something');
    expect(document.querySelector<HTMLElement>('[role="dialog"]')!.style.display).toBe('flex');
  });
});
