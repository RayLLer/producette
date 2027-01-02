'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { clientIp, clientUserAgent, requireOnboardedUser } from '@/lib/server/onboarding';
import { signContractAsHost } from '@/lib/server/contracts';
import { startClientPayment } from '@/lib/server/payments';
import { SIGNATURE_NAME_MAX } from '@/lib/domain/contracts';

// "Firmar y aceptar" of the Host (N8 8a; alcance 133). Returns null or a key of
// Contracts.errors. lib/server/contracts checks, with the row locked, that it is this Host's turn,
// that the 12 h haven't passed, that the PDF exists and that their identity is verified; the
// signature records the typed name, the date, the IP, the browser and the PDF's hash.
const Sign = z.object({
  id: z.uuid(),
  name: z.string().max(SIGNATURE_NAME_MAX * 2),
  agree: z.literal(true),
});

export async function signContractAction(input: z.input<typeof Sign>): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = Sign.safeParse(input);
  if (!parsed.success) return 'invalid';
  const h = await headers();
  try {
    const result = await signContractAsHost(viewer, parsed.data.id, {
      name: parsed.data.name,
      ip: clientIp(h),
      userAgent: clientUserAgent(h),
    });
    return result.ok ? null : result.error;
  } catch {
    console.error('[contracts] could not sign a contract');
    return 'generic';
  }
}

// "Firmar y pagar" of the Client (N8 8b; alcance 133, 138). The name is only used while the
// contract still waits for their signature; once signed, a retry (declined card, closed tab) gets
// the same PaymentIntent back. Returns the client secret for the Payment Element, never an amount:
// the browser shows the total the server rendered, and the PaymentIntent carries the one frozen
// in the quote. The payment is marked by the webhook, not by this action.
const Pay = z.object({
  id: z.uuid(),
  name: z.string().max(SIGNATURE_NAME_MAX * 2),
  agree: z.boolean(),
});

export async function startPaymentAction(
  input: z.input<typeof Pay>,
): Promise<{ clientSecret: string } | { error: string }> {
  const viewer = await requireOnboardedUser();
  const parsed = Pay.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const h = await headers();
  try {
    const result = await startClientPayment(viewer, parsed.data.id, {
      name: parsed.data.name,
      agree: parsed.data.agree,
      ip: clientIp(h),
      userAgent: clientUserAgent(h),
    });
    return result.ok ? { clientSecret: result.clientSecret } : { error: result.error };
  } catch {
    console.error('[payments] could not start a payment');
    return { error: 'payGeneric' };
  }
}
