import { dialogStyles } from './dialogStyles';
import { Modal } from './Modal';

export interface ChoiceRequest<T extends string = string> {
  title: string;
  message: string;
  /** In the order shown. The last one is the suggested one and takes the focus. */
  choices: readonly { id: T; label: string }[];
}

/** Asks which of a few things to do, inside the chart. Closing it answers null. */
export class ChoiceDialog extends Modal {
  private resolveRequest: ((choice: string | null) => void) | null = null;

  constructor() {
    // Modal builds its heading only when given a title; each request replaces this one.
    super({ title: 'Choose', width: 340, maxHeight: 'min(80vh, calc(100% - 40px))', position: 'absolute' });
    this.contentEl.style.padding = '0';
  }

  request<T extends string>(request: ChoiceRequest<T>): Promise<T | null> {
    this.settle(null);
    if (!this.isMounted()) return Promise.resolve(null);
    this.setTitle(request.title);
    this.renderChoices(request);
    return new Promise((resolve) => {
      this.resolveRequest = resolve as (choice: string | null) => void;
      this.open();
      this.contentEl.querySelector<HTMLButtonElement>('button:last-of-type')?.focus();
    });
  }

  protected onClose(): void {
    this.settle(null);
  }

  private settle(choice: string | null): void {
    const resolve = this.resolveRequest;
    this.resolveRequest = null;
    resolve?.(choice);
  }

  private renderChoices({ message, choices }: ChoiceRequest): void {
    this.contentEl.innerHTML = '';
    const body = document.createElement('div');
    Object.assign(body.style, dialogStyles.form);
    const text = document.createElement('div');
    text.textContent = message;
    Object.assign(text.style, {
      color: 'var(--tc-text, #d1d4dc)',
      fontSize: '13px',
      lineHeight: '1.4',
      whiteSpace: 'normal',
    });
    const buttons = document.createElement('div');
    Object.assign(buttons.style, dialogStyles.buttons, { flexWrap: 'wrap' });
    choices.forEach(({ id, label }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      Object.assign(button.style, dialogStyles.button, index === choices.length - 1 ? dialogStyles.submitButton : {});
      button.addEventListener('click', () => {
        this.settle(id);
        this.close();
      });
      buttons.appendChild(button);
    });
    body.append(text, buttons);
    this.contentEl.appendChild(body);
  }
}
