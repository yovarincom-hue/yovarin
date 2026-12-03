import { NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { getAdminRole } from '@/lib/cloudflare-access';

export async function authorizeAdminRequest(
  request,
  { roles = ['owner', 'admin', 'agent', 'viewer'], mutation = false } = {}
) {
  const admin = await getAdminRole(request);
  if (!admin) {
    return {
      admin: null,
      response: NextResponse.json(
        { error: 'You are not authorized to access this resource.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  if (!roles.includes(admin.role)) {
    return {
      admin,
      response: NextResponse.json(
        { error: 'Your admin role does not allow this action.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  if (mutation) {
    const origin = request.headers.get('Origin');
    const fetchSite = request.headers.get('Sec-Fetch-Site');
    let sameOrigin = false;
    try {
      sameOrigin = Boolean(origin) && new URL(origin).origin === new URL(request.url).origin;
    } catch {
      sameOrigin = false;
    }

    if (!sameOrigin || (fetchSite && fetchSite !== 'same-origin')) {
      return {
        admin,
        response: NextResponse.json(
          { error: 'Cross-origin admin requests are not allowed.' },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        ),
      };
    }
  }

  const { env } = await getCloudflareContext({ async: true });
  if (!env.ADMIN_API_LIMITER) {
    throw new Error('The Cloudflare ADMIN_API_LIMITER binding is not configured.');
  }
  const rateLimit = await env.ADMIN_API_LIMITER.limit({
    key: `${admin.email}:${mutation ? 'write' : 'read'}`,
  });
  if (!rateLimit.success) {
    return {
      admin,
      response: NextResponse.json(
        { error: 'Admin request limit reached. Try again shortly.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  return { admin, response: null };
}

export function adminJson(data, init = {}) {
  return NextResponse.json(data, {
    ...init,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...init.headers,
    },
  });
}
