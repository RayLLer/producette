import { describe, expect, it } from 'vitest';
import { formatUsd } from './format';

describe('formatUsd: dólares como se escriben en Miami, en los dos idiomas', () => {
  it('español de EE. UU.: $3,570.00, no 3570,00 US$', () => {
    expect(formatUsd(357_000, 'es')).toBe('$3,570.00');
  });

  it('inglés de EE. UU.', () => {
    expect(formatUsd(357_000, 'en')).toBe('$3,570.00');
  });

  it('sin decimales cuando se pide', () => {
    expect(formatUsd(270_000, 'es', { whole: true })).toBe('$2,700');
  });

  it('centavos sueltos y cero', () => {
    expect(formatUsd(5, 'en')).toBe('$0.05');
    expect(formatUsd(0, 'es')).toBe('$0.00');
  });
});
