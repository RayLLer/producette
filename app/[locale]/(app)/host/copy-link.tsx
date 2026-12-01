'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

// The link stays visible and selectable: copying is a shortcut, not the only way.
export function CopyLink({ url }: { url: string }) {
  const t = useTranslations('HostPanel.referral');
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // clipboard blocked: the person selects the text by hand
    }
  }

  return (
    <div className="grid gap-2 tablet:flex tablet:items-center">
      <code className="min-w-0 break-all rounded-md border bg-background px-3 py-2 text-sm">{url}</code>
      <Button type="button" variant="outline" onClick={copy} className="h-11 justify-self-start px-5">
        {t('copy')}
      </Button>
      <span role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {copied ? t('copied') : ''}
      </span>
    </div>
  );
}
