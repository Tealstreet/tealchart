/** Shared by the chart's small dialogs. */
export const dialogStyles = {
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
