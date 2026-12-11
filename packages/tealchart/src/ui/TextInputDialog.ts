/**
 * TextInputDialog - chart-contained replacement for `window.prompt()`.
 *
 * Electron does not implement `prompt()` (it throws "prompt() is not
 * supported."), and WebViews may not either, so every text the chart asks for
 * is typed here instead. `request` resolves the trimmed text, or null when the
 * user cancels or submits nothing, which is what callers used to get from a
 * dismissed prompt.
 */

import { Modal } from './Modal';

export interface TextInputRequest {
  title: string;
  defaultValue?: string;
  placeholder?: string;
  submitLabel?: string;
  /** Returns an error to show and keep the dialog open, or null to accept the text. */
  validate?: (value: string) => string | null;
}

const dialogStyles = {
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '12px 16px',
  } as Partial<CSSStyleDeclaration>,
  input: {
    padding: '6px 8px',
    fontSize: '13px',
    color: 'var(--tc-text, #d1d4dc)',
    backgroundColor: 'transparent',
    border: '1px solid var(--tc-border, #363a45)',
    borderRadius: '4px',
    outline: 'none',
  } as Partial<CSSStyleDeclaration>,
  error: {
    fontSize: '12px',
    lineHeight: '1.4',
    color: 'var(--tc-warning, #ff9800)',
  } as Partial<CSSStyleDeclaration>,
  buttons: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
  } as Partial<CSSStyleDeclaration>,
  button: {
    padding: '6px 14px',
    fontSize: '12px',
    fontWeight: '500',
    borderRadius: '4px',
    cursor: 'pointer',
    color: 'var(--tc-text2, #787b86)',
    backgroundColor: 'transparent',
    border: '1px solid var(--tc-border, #363a45)',
  } as Partial<CSSStyleDeclaration>,
  submitButton: {
    color: 'var(--tc-text, #d1d4dc)',
    backgroundColor: 'var(--tc-hover-bg, rgba(255, 255, 255, 0.05))',
  } as Partial<CSSStyleDeclaration>,
};

export class TextInputDialog extends Modal {
  private resolveRequest: ((value: string | null) => void) | null = null;

  constructor() {
    // Modal builds its heading only when given a title; each request replaces this one.
    super({ title: 'Enter text', width: 300, maxHeight: 'min(80vh, calc(100% - 40px))', position: 'absolute' });
    this.contentEl.style.padding = '0';
  }

  request(request: TextInputRequest): Promise<string | null> {
    this.settle(null);
    if (!this.isMounted()) return Promise.resolve(null);
    this.setTitle(request.title);
    this.renderForm(request);
    return new Promise((resolve) => {
      this.resolveRequest = resolve;
      this.open();
      this.contentEl.querySelector('input')?.focus();
    });
  }

  protected onClose(): void {
    this.settle(null);
  }

  private settle(value: string | null): void {
    const resolve = this.resolveRequest;
    this.resolveRequest = null;
    resolve?.(value);
  }

  private renderForm(request: TextInputRequest): void {
    this.contentEl.innerHTML = '';
    const form = document.createElement('form');
    Object.assign(form.style, dialogStyles.form);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = request.defaultValue ?? '';
    input.placeholder = request.placeholder ?? '';
    input.setAttribute('aria-label', request.title);
    Object.assign(input.style, dialogStyles.input);
    form.appendChild(input);

    const errorEl = document.createElement('div');
    errorEl.setAttribute('role', 'alert');
    Object.assign(errorEl.style, dialogStyles.error);
    errorEl.hidden = true;
    form.appendChild(errorEl);
    input.addEventListener('input', () => {
      errorEl.hidden = true;
    });

    const buttons = document.createElement('div');
    Object.assign(buttons.style, dialogStyles.buttons);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    Object.assign(cancel.style, dialogStyles.button);
    cancel.addEventListener('click', () => this.close());
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = request.submitLabel ?? 'OK';
    Object.assign(submit.style, dialogStyles.button, dialogStyles.submitButton);
    buttons.append(cancel, submit);
    form.appendChild(buttons);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = input.value.trim();
      const error = value ? (request.validate?.(value) ?? null) : null;
      if (error) {
        errorEl.textContent = error;
        errorEl.hidden = false;
        return;
      }
      this.settle(value || null);
      this.close();
    });
    this.contentEl.appendChild(form);
  }
}
