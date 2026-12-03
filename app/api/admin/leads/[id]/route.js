import { adminJson, authorizeAdminRequest } from '@/lib/admin-api-security';
import { updateConsultationLeadStatus } from '@/lib/database';

const LEAD_STATUSES = new Set(['new', 'contacted', 'scheduled', 'closed']);

export async function PATCH(request, { params }) {
  try {
    const authorization = await authorizeAdminRequest(request, {
      roles: ['owner', 'admin', 'agent'],
      mutation: true,
    });
    if (authorization.response) return authorization.response;

    const body = await request.json().catch(() => null);
    if (!body || !LEAD_STATUSES.has(body.status)) {
      return adminJson({ error: 'Invalid lead status.' }, { status: 400 });
    }

    const updated = await updateConsultationLeadStatus(params.id, body.status);
    if (!updated) {
      return adminJson({ error: 'Consultation lead not found.' }, { status: 404 });
    }

    return adminJson({ success: true });
  } catch (error) {
    console.error('Admin lead update failed:', error);
    return adminJson(
      { error: 'Could not update consultation lead.' },
      { status: 500 }
    );
  }
}
