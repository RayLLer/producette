import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { routing } from '@/i18n/routing';
import { updateSession } from '@/lib/supabase/proxy';
import { appEnv } from '@/lib/app-env';
import { legacyAuthPath, localeFrom } from '@/lib/domain/auth-errors';

const handleI18nRouting = createIntlMiddleware(routing);

const CACHE_HEADERS = ['cache-control', 'expires', 'pragma'] as const;

function carrySupabase(from: NextResponse, to: NextResponse): NextResponse {
  from.cookies.getAll().forEach((cookie) => to.cookies.set(cookie));
  for (const h of CACHE_HEADERS) {
    const v = from.headers.get(h);
    if (v) to.headers.set(h, v);
  }
  return to;
}

export async function proxy(request: NextRequest) {
  const { supabaseResponse, claims } = await updateSession(request);
  const { pathname } = request.nextUrl;

  // Paso 9: contraseña de staging se añade aquí.

  // Old English account pages (/auth/login…) now live under /es and /en (N1).
  const legacy = legacyAuthPath(pathname);
  if (legacy) {
    const locale = localeFrom(request.cookies.get('NEXT_LOCALE')?.value, request.headers.get('accept-language'));
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}${legacy}`;
    return noindex(carrySupabase(supabaseResponse, NextResponse.redirect(url, 308)));
  }

  // Rutas sin idioma: panel admin, auth del servidor y las rutas /api que pasan por aquí (las que
  // necesitan la sesión, como las fotos del chat; webhooks e internas no pasan por el proxy).
  if (pathname.startsWith('/admin') || pathname.startsWith('/auth/') || pathname.startsWith('/api/')) {
    if (pathname.startsWith('/admin') && !claims) {
      const url = request.nextUrl.clone();
      url.pathname = '/es/login'; // the panel is in Spanish
      url.searchParams.set('next', pathname);
      return noindex(carrySupabase(supabaseResponse, NextResponse.redirect(url)));
    }
    return noindex(supabaseResponse);
  }

  return noindex(carrySupabase(supabaseResponse, handleI18nRouting(request)));
}

function noindex(response: NextResponse): NextResponse {
  if (appEnv !== 'production') {
    response.headers.set('X-Robots-Tag', 'noindex');
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!api/webhooks|api/internal|_next/static|_next/image|_vercel|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
