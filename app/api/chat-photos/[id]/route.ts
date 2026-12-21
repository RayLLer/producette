import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/server/auth';
import { chatPhotoUrl } from '@/lib/server/chat-photos';

// A chat photo (N6 2b): checks the session and that the viewer is one of the two people, then
// redirects to a signed URL of the private bucket chat-files that lasts 2 minutes. The URL is
// created on each request and never stored or cached (CLAUDE.md: short signed URLs).
const Query = z.object({ id: z.uuid(), w: z.enum(['400', '1600']).default('400') });

const PRIVATE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsed = Query.safeParse({ id: (await params).id, w: request.nextUrl.searchParams.get('w') ?? undefined });
  if (!parsed.success) return new NextResponse(null, { status: 404, headers: PRIVATE });
  const viewer = await getViewer();
  if (!viewer) return new NextResponse(null, { status: 401, headers: PRIVATE });
  const url = await chatPhotoUrl(viewer, parsed.data.id, Number(parsed.data.w) as 400 | 1600);
  // Someone else's photo and a missing one look the same.
  if (!url) return new NextResponse(null, { status: 404, headers: PRIVATE });
  return NextResponse.redirect(url, { status: 302, headers: PRIVATE });
}
