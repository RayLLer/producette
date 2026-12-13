import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serverEnv } from '@/lib/env';

// Supabase with the secret key (sb_secret_…): bypasses RLS and Storage policies. Server only,
// and only after the caller authorized the action (requireUser + ownership). Today it is used
// for Storage: signed upload URLs, reading originals and publishing processed photos.
let client: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serverEnv.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

/** Public URL of an object in a public bucket (listing-photos). */
export function publicStorageUrl(bucket: string, path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}
