/**
 * Money for the interface. Amounts are integer cents (CLAUDE.md → Dinero). Producette works in
 * US dollars in Miami, so both languages use the United States conventions: Spanish as es-US
 * ("$3,570.00"), not Spain's "3570,00 US$". Shared by server and client components.
 */
const formatters = new Map<string, Intl.NumberFormat>();

export function formatUsd(cents: number, locale: string, options: { whole?: boolean } = {}): string {
  const tag = locale === 'en' ? 'en-US' : 'es-US';
  const key = `${tag}:${options.whole ? 'whole' : 'cents'}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(tag, {
      style: 'currency',
      currency: 'USD',
      ...(options.whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    });
    formatters.set(key, formatter);
  }
  return formatter.format(cents / 100);
}
