import type { NextRequest } from 'next/server';
import { getFromR2 } from '@/lib/r2';

// Only content prefixes written by the admin actions (see lib/r2.ts and the
// gallery actions) may be served. Anything else in the bucket stays private.
const ALLOWED_PREFIXES = [
  'documents/',
  'program-documents/',
  'news/',
  'achievements/',
  'gallery/',
];

function isServableKey(key: string): boolean {
  if (!ALLOWED_PREFIXES.some((p) => key.startsWith(p))) return false;
  return key.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ key: string[] }> }
) {
  const { key } = await params;
  const objectKey = key.join('/');

  if (!isServableKey(objectKey)) return new Response(null, { status: 404 });

  const result = await getFromR2(objectKey);
  if (!result) return new Response(null, { status: 404 });

  return new Response(result.body, {
    headers: {
      'Content-Type': result.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
