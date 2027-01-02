const isDollar = (currency: string) => /^(USD|FDUSD)/.test(currency);

/**
 * What a unit of a currency is worth in dollars, by the prices of the same exchange, or NaN. Coins have a price in
 * dollars. For euros and the like, it is the other way round.
 */
export function dollarsFor(currency: string, priceOf: (base: string, quote: string) => number | undefined): number {
  if (isDollar(currency)) return 1;
  return priceOf(currency, 'USDT') ?? 1 / (priceOf('USDT', currency) ?? priceOf('USDC', currency) ?? NaN);
}

/** How many decimals a step such as `0.00100` has. */
export const decimalsOf = (step: string): number => step.split('.')[1]?.replace(/0+$/, '').length ?? 0;
