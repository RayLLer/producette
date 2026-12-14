/** Avatar initials: first letter of the first and last word of the name, else of the email. */
export function initialsFor(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const first = [...words[0]!][0]!;
    const last = words.length > 1 ? [...words[words.length - 1]!][0]! : '';
    return (first + last).toLocaleUpperCase('es');
  }
  const fromEmail = email?.trim()[0];
  return fromEmail ? fromEmail.toLocaleUpperCase('es') : '?';
}

/**
 * Name of a Host on public pages (decision of 2026-12-14): first word of the account name and the
 * initial of the second ("Marcos López Pérez" → "Marcos L."), as in the prototype. The full name
 * never reaches the public pages.
 */
export function publicHostName(name: string | null | undefined): string | null {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  if (words.length === 1) return words[0]!;
  return `${words[0]} ${[...words[1]!][0]!.toLocaleUpperCase('es')}.`;
}

/** "Los primeros 100 proveedores … pagan 8% de por vida" (alcance 257). */
export const FOUNDER_LIMIT = 100;

export function foundersLeft(founders: number): number {
  return Math.max(0, FOUNDER_LIMIT - founders);
}

/** Rates of fee_settings (basis points) as the percentages the public pages show. */
export function feePercents(settings: {
  providerBps: number;
  clientBps: number;
  founderBps: number;
  referralBps: number;
}): Record<'clientFee' | 'hostFee' | 'founderFee' | 'referralFee' | 'hostShare' | 'founderShare', string> {
  const pct = (bps: number) => String(Number((bps / 100).toFixed(2)));
  return {
    clientFee: pct(settings.clientBps),
    hostFee: pct(settings.providerBps),
    founderFee: pct(settings.founderBps),
    referralFee: pct(settings.referralBps),
    hostShare: pct(10_000 - settings.providerBps),
    founderShare: pct(10_000 - settings.founderBps),
  };
}
