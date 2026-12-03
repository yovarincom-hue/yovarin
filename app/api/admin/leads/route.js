import { adminJson, authorizeAdminRequest } from '@/lib/admin-api-security';
import { listConsultationLeads } from '@/lib/database';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const authorization = await authorizeAdminRequest(request);
    if (authorization.response) return authorization.response;

    const url = new URL(request.url);
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100);
    const page = Math.max(Number(url.searchParams.get('page')) || 1, 1);
    const leads = await listConsultationLeads(limit, (page - 1) * limit);

    return adminJson({ leads, page, limit });
  } catch (error) {
    console.error('Admin leads request failed:', error);
    return adminJson(
      { error: 'Could not load consultation leads.' },
      { status: 500 }
    );
  }
}
