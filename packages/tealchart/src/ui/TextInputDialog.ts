/**
 * TextInputDialog - chart-contained replacement for `window.prompt()`.
 *
 * Electron does not implement `prompt()` (it throws "prompt() is not
 * supported."), and WebViews may not either, so every text the chart asks for
 * is typed here instead. `request` resolves the trimmed text, or null when the
 * user cancels or submits nothing, which is what callers used to get from a
 * dismissed prompt. A request with `validate` decides about empty text itself.
 */

import { Modal } from './Modal';

let nextErrorId = 0;

export interface TextInputRequest {
  title: string;
  defaultValue?: string;
  /** Select the default text, so typing replaces it as in a native prompt. */
  selectDefaultValue?: boolean;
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
  // Inline styles cannot target :focus, so focus swaps these in.
  inputFocused: {
    borderColor: 'var(--tc-accent, #2962ff)',
    boxShadow: '0 0 0 1px var(--tc-accent, #2962ff)',
  } as Partial<CSSStyleDeclaration>,
  inputBlurred: {
    borderColor: 'var(--tc-border, #363a45)',
    boxShadow: 'none',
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
      const input = this.contentEl.querySelector('input');
      input?.focus();
      if (request.selectDefaultValue) input?.select();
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
    input.addEventListener('focus', () => Object.assign(input.style, dialogStyles.inputFocused));
    input.addEventListener('blur', () => Object.assign(input.style, dialogStyles.inputBlurred));
    form.appendChild(input);

    const errorEl = document.createElement('div');
    errorEl.id = `tc-text-input-error-${++nextErrorId}`;
    errorEl.setAttribute('role', 'alert');
    Object.assign(errorEl.style, dialogStyles.error);
    form.appendChild(errorEl);
    input.setAttribute('aria-describedby', errorEl.id);
    const showError = (error: string | null) => {
      errorEl.textContent = error ?? '';
      errorEl.hidden = !error;
      input.setAttribute('aria-invalid', String(Boolean(error)));
    };
    showError(null);
    input.addEventListener('input', () => showError(null));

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
      const error = request.validate?.(value) ?? null;
      if (error) {
        showError(error);
        return;
      }
      this.settle(value || null);
      this.close();
    });
    this.contentEl.appendChild(form);
  }
}
