import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/server/auth';
import { contractPdfUrl } from '@/lib/server/contracts';

// A contract PDF (N8 8a): checks the session and that the viewer is one of the two parties, then
// redirects to a signed URL of the private bucket contracts that lasts 2 minutes. The URL is
// created on each request and never stored or cached (CLAUDE.md: short signed URLs).
const PRIVATE = { 'Cache-Control': 'private, no-store' };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) return new NextResponse(null, { status: 404, headers: PRIVATE });
  const viewer = await getViewer();
  if (!viewer) return new NextResponse(null, { status: 401, headers: PRIVATE });
  const url = await contractPdfUrl(viewer, parsed.data);
  // Someone else's contract, a missing one and one whose PDF isn't ready yet look the same.
  if (!url) return new NextResponse(null, { status: 404, headers: PRIVATE });
  return NextResponse.redirect(url, { status: 302, headers: PRIVATE });
}
