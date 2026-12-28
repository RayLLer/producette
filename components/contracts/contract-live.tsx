'use client';

import { useEffect } from 'react';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';

/**
 * Keeps the contract page current: the contracts trigger broadcasts each change (PDF ready,
 * signed, expired…) on the conversation's private channel, and the page is read again from the
 * server. Renders nothing.
 */
export function ContractLive({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void (async () => {
      await supabase.realtime.setAuth(); // the session token authorizes the private channel
      if (cancelled) return;
      channel = supabase
        .channel(`conversation:${conversationId}`, { config: { private: true } })
        .on('broadcast', { event: 'contract' }, () => router.refresh())
        .subscribe((status) => {
          // Catch up with whatever changed between the render and the subscription.
          if (status === 'SUBSCRIBED') router.refresh();
        });
    })();
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [conversationId, router]);
  return null;
}
