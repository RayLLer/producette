import { BadgeCheck } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

// "Identidad verificada" (alcance 61). Protection green is reserved for Pago Protegido,
// Verificado and insurance (brand manual), and it always comes with text, never color alone.
export async function IdentityBadge({ verified }: { verified: boolean }) {
  const t = await getTranslations('Identity');
  if (!verified) {
    return <span className="text-sm text-muted-foreground">{t('unverified')}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-protect/10 px-2.5 py-1 text-sm font-medium text-protect">
      <BadgeCheck className="size-4" aria-hidden="true" />
      {t('badge')}
    </span>
  );
}
