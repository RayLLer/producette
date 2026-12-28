import 'server-only';
import { after } from 'next/server';
import { generateContractPdf } from '@/lib/server/contracts';

/**
 * Renders a new contract's PDF once the response is sent (render and upload take a moment, and
 * they can't run inside the acceptance transaction: the PDF needs the committed row). If it fails
 * here, the sweep job contract-pdfs picks it up within a minute.
 */
export function generateContractPdfAfterResponse(contractId: string | null | undefined): void {
  if (!contractId) return;
  after(async () => {
    try {
      await generateContractPdf(contractId);
    } catch {
      console.error(`[contracts] PDF of ${contractId} failed; the sweep retries`);
    }
  });
}
