'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { clientIp, clientUserAgent, requireOnboardedUser } from '@/lib/server/onboarding';
import { signContractAsHost } from '@/lib/server/contracts';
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
