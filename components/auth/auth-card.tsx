import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Shared frame of the account pages (log in, sign up, recovery, errors).
export function AuthCard({
  title,
  description,
  notice,
  children,
}: {
  title: string;
  description?: string;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex w-full justify-center px-4 py-10 tablet:py-16">
      <div className="flex w-full max-w-sm flex-col gap-4">
        {notice}
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">
              <h1>{title}</h1>
            </CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </CardHeader>
          <CardContent className="flex flex-col gap-6">{children}</CardContent>
        </Card>
      </div>
    </main>
  );
}
