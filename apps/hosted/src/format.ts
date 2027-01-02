export function formatPrice(price: number, decimals: number): string {
  if (Number.isNaN(price)) return '-';
  return price.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatPercent(percent: number): string {
  if (Number.isNaN(percent)) return '-';
  return `${percent > 0 ? '+' : ''}${percent.toFixed(2)}%`;
}

const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
});
export const formatUsd = (amount: number): string => (Number.isNaN(amount) ? '-' : compactUsd.format(amount));
