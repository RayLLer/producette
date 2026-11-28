import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { switchMode } from '@/app/[locale]/mode-actions';
import type { AccountMode } from '@/lib/server/site';

// Cliente | Host switch (prototype). The mode is stored on the server (accounts.active_mode).
// Without a Host profile, "Host" leads to the page that explains how to become a Host.
export function ModeSwitch({
  active,
  hasHostProfile,
  labels,
}: {
  active: AccountMode;
  hasHostProfile: boolean;
  labels: { group: string; client: string; host: string };
}) {
  const item = (on: boolean) =>
    cn(
      'inline-flex h-9 min-w-11 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors',
      on ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <div role="group" aria-label={labels.group} className="hidden rounded-lg border bg-card p-0.5 tablet:flex">
      <form action={switchMode}>
        <input type="hidden" name="mode" value="client" />
        <button type="submit" className={item(active === 'client')} aria-pressed={active === 'client'}>
          {labels.client}
        </button>
      </form>
      {hasHostProfile ? (
        <form action={switchMode}>
          <input type="hidden" name="mode" value="host" />
          <button type="submit" className={item(active === 'host')} aria-pressed={active === 'host'}>
            {labels.host}
          </button>
        </form>
      ) : (
        <Link href="/become-a-host" className={item(false)}>
          {labels.host}
        </Link>
      )}
    </div>
  );
}
