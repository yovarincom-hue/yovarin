import { getCloudflareContext } from '@opennextjs/cloudflare';
import { authorizeAdminRequest, adminJson } from '@/lib/admin-api-security';

export const dynamic = 'force-dynamic';

const CONTACT_STATUSES = new Set(['lead', 'active', 'customer', 'inactive']);
const OPPORTUNITY_STAGES = new Set([
  'prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost',
]);
const TASK_STATUSES = new Set(['open', 'in_progress', 'done', 'cancelled']);
const TASK_PRIORITIES = new Set(['low', 'normal', 'high']);
const ACTIVITY_TYPES = new Set(['note', 'call', 'email', 'meeting']);
const TEAM_ROLES = new Set(['admin', 'agent', 'viewer']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CSV_ROWS = 100;

class CrmRequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value, field, maxLength, { required = false } = {}) {
  if (typeof value !== 'string') {
    throw new CrmRequestError(`${field} must be text.`);
  }
  const normalized = value.trim();
  if ((required && !normalized) || normalized.length > maxLength) {
    throw new CrmRequestError(`${field} is required and must be at most ${maxLength} characters.`);
  }
  return normalized;
}

function email(value, field = 'Email') {
  const normalized = text(value, field, 320);
  if (normalized && !EMAIL_PATTERN.test(normalized)) {
    throw new CrmRequestError(`${field} must be a valid email address.`);
  }
  return normalized.toLowerCase();
}

function enumValue(value, allowed, field) {
  if (!allowed.has(value)) {
    throw new CrmRequestError(`${field} is not valid.`);
  }
  return value;
}

function integer(value, field, min, max, fallback = 0) {
  if (value == null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new CrmRequestError(`${field} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function dateValue(value, field) {
  const normalized = text(value ?? '', field, 40);
  if (normalized && !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?Z?)?)?$/.test(normalized)) {
    throw new CrmRequestError(`${field} must use an ISO date or datetime.`);
  }
  return normalized;
}

async function getBody(request) {
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > 1_000_000) {
    throw new CrmRequestError('Request body is too large.', 413);
  }
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) {
    throw new CrmRequestError('Request body is too large.', 413);
  }
  const body = JSON.parse(rawBody);
  if (!isRecord(body)) throw new CrmRequestError('Invalid request body.');
  return body;
}

function pageOptions(url) {
  const rawPage = Number(url.searchParams.get('page'));
  const rawLimit = Number(url.searchParams.get('limit'));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 25;
  return { page, limit, offset: (page - 1) * limit };
}

function safeCsvCell(value) {
  let cell = String(value ?? '');
  if (/^[\s]*[=+\-@]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replace(/"/g, '""')}"`;
}

function toCsv(columns, rows) {
  return [columns.join(','), ...rows.map((row) => columns.map((column) => safeCsvCell(row[column])).join(','))].join('\r\n');
}

function parseCsv(csv) {
  const rows = [];
  let values = [];
  let current = '';
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        current += character;
      }
    } else if (character === '"') {
      if (current || closedQuote) throw new CrmRequestError('CSV contains an unexpected quote.');
      quoted = true;
    } else if (character === ',') {
      values.push(current);
      current = '';
      closedQuote = false;
    } else if (character === '\r' || character === '\n') {
      if (closedQuote) closedQuote = false;
      values.push(current);
      if (values.length > 1 || values[0] !== '') rows.push(values);
      values = [];
      current = '';
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
    } else {
      if (closedQuote) throw new CrmRequestError('CSV contains characters after a quoted field.');
      current += character;
    }
  }
  if (quoted) throw new CrmRequestError('CSV contains an unclosed quoted field.');
  values.push(current);
  if (values.length > 1 || values[0] !== '') rows.push(values);
  return rows;
}

async function lookup(database, id, entityType) {
  return database.prepare(`SELECT id FROM ${entityType} WHERE id = ?`).bind(id).first();
}

async function validateTeamAssignee(database, assignedEmail, ownerEmail, field) {
  if (!assignedEmail) throw new CrmRequestError(`${field} is required.`);
  if (assignedEmail === ownerEmail) return assignedEmail;
  const member = await database
    .prepare('SELECT email FROM admin_users WHERE email = ? AND is_active = 1')
    .bind(assignedEmail)
    .first();
  if (!member) throw new CrmRequestError(`${field} must be an active admin team member.`);
  return assignedEmail;
}

async function listResource(database, resource, url, pagination, admin) {
  const { page, limit, offset } = pagination;
  const search = (url.searchParams.get('search') || '').trim().slice(0, 100);
  const status = url.searchParams.get('status') || '';
  const stage = url.searchParams.get('stage') || '';
  const requestedOwner = (url.searchParams.get('owner') || '').trim().slice(0, 320).toLowerCase();
  const ownerEmail = admin.role === 'agent' && ['opportunities', 'tasks'].includes(resource)
    ? admin.email
    : requestedOwner;
  let result;
  let count;

  if (resource === 'contacts') {
    const where = `WHERE (? = '' OR
      instr(lower(c.full_name), lower(?)) > 0 OR
      instr(lower(c.email), lower(?)) > 0 OR
      instr(lower(c.phone), lower(?)) > 0 OR
      instr(lower(c.job_title), lower(?)) > 0 OR
      instr(lower(COALESCE(co.name, '')), lower(?)) > 0)
      AND (? = '' OR c.status = ?)`;
    const binds = [search, search, search, search, search, search, status, status];
    [count, result] = await Promise.all([
      database.prepare(
        `SELECT COUNT(*) AS total FROM crm_contacts c
         LEFT JOIN crm_companies co ON co.id = c.company_id ${where}`
      ).bind(...binds).first(),
      database.prepare(
        `SELECT c.id, c.company_id, c.full_name, c.email, c.phone, c.job_title,
                c.source, c.status, c.notes, c.created_at, c.updated_at,
                co.name AS company_name
         FROM crm_contacts c LEFT JOIN crm_companies co ON co.id = c.company_id
         ${where} ORDER BY c.updated_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'companies') {
    const where = `WHERE (? = '' OR instr(lower(name), lower(?)) > 0 OR
      instr(lower(website), lower(?)) > 0 OR instr(lower(industry), lower(?)) > 0)
      AND (? = '' OR status = ?)`;
    const binds = [search, search, search, search, status, status];
    [count, result] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM crm_companies ${where}`).bind(...binds).first(),
      database.prepare(
        `SELECT co.*, (SELECT COUNT(*) FROM crm_contacts c WHERE c.company_id = co.id) AS contact_count,
          (SELECT COUNT(*) FROM crm_opportunities o WHERE o.company_id = co.id AND o.stage NOT IN ('won','lost')) AS open_opportunities
         FROM crm_companies co ${where} ORDER BY co.updated_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'opportunities') {
    const where = `WHERE (? = '' OR instr(lower(o.title), lower(?)) > 0 OR
      instr(lower(COALESCE(co.name, '')), lower(?)) > 0 OR
      instr(lower(COALESCE(c.full_name, '')), lower(?)) > 0 OR
      instr(lower(o.owner_email), lower(?)) > 0)
      AND (? = '' OR o.stage = ?) AND (? = '' OR o.owner_email = ?)`;
    const binds = [search, search, search, search, search, stage, stage, ownerEmail, ownerEmail];
    [count, result] = await Promise.all([
      database.prepare(
        `SELECT COUNT(*) AS total FROM crm_opportunities o
         LEFT JOIN crm_companies co ON co.id = o.company_id
         LEFT JOIN crm_contacts c ON c.id = o.contact_id ${where}`
      ).bind(...binds).first(),
      database.prepare(
        `SELECT o.*, co.name AS company_name, c.full_name AS contact_name
         FROM crm_opportunities o
         LEFT JOIN crm_companies co ON co.id = o.company_id
         LEFT JOIN crm_contacts c ON c.id = o.contact_id
         ${where} ORDER BY o.updated_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'tasks') {
    const where = `WHERE (? = '' OR instr(lower(t.title), lower(?)) > 0 OR
      instr(lower(t.description), lower(?)) > 0 OR instr(lower(t.assigned_to), lower(?)) > 0)
      AND (? = '' OR t.status = ?) AND (? = '' OR t.assigned_to = ?)`;
    const binds = [search, search, search, search, status, status, ownerEmail, ownerEmail];
    [count, result] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM crm_tasks t ${where}`).bind(...binds).first(),
      database.prepare(
        `SELECT t.*, c.full_name AS contact_name, o.title AS opportunity_title
         FROM crm_tasks t
         LEFT JOIN crm_contacts c ON c.id = t.contact_id
         LEFT JOIN crm_opportunities o ON o.id = t.opportunity_id
         ${where} ORDER BY CASE t.status WHEN 'done' THEN 1 ELSE 0 END,
         CASE WHEN t.due_at = '' THEN 1 ELSE 0 END, t.due_at LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'activities') {
    const where = `WHERE (? = '' OR instr(lower(a.subject), lower(?)) > 0 OR
      instr(lower(a.body), lower(?)) > 0 OR instr(lower(a.actor_email), lower(?)) > 0)`;
    const binds = [search, search, search, search];
    [count, result] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM crm_activities a ${where}`).bind(...binds).first(),
      database.prepare(
        `SELECT a.*, c.full_name AS contact_name, o.title AS opportunity_title
         FROM crm_activities a
         LEFT JOIN crm_contacts c ON c.id = a.contact_id
         LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
         ${where} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'newsletter') {
    const where = `WHERE (? = '' OR instr(lower(email), lower(?)) > 0)`;
    const binds = [search, search];
    [count, result] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM newsletter_subscribers ${where}`).bind(...binds).first(),
      database.prepare(
        `SELECT email, subscribed_at, is_active FROM newsletter_subscribers
         ${where} ORDER BY subscribed_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else if (resource === 'leads') {
    const where = `WHERE (? = '' OR instr(lower(full_name), lower(?)) > 0 OR
      instr(lower(work_email), lower(?)) > 0 OR instr(lower(company_name), lower(?)) > 0)
      AND (? = '' OR status = ?)`;
    const binds = [search, search, search, search, status, status];
    [count, result] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM consultation_leads ${where}`).bind(...binds).first(),
      database.prepare(
        `SELECT id, full_name, work_email, phone_number, company_name, industry,
                estimated_users, service_required, timeline, target_modules, notes,
                status, created_at FROM consultation_leads
         ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
      ).bind(...binds, limit, offset).all(),
    ]);
  } else {
    throw new CrmRequestError('Unknown CRM resource.');
  }

  return { items: result.results, page, limit, total: count.total };
}

async function summary(database, admin) {
  const [contacts, companies, openOpportunities, pipeline, tasks, overdue, recentActivities, leadCount] =
    await Promise.all([
      database.prepare('SELECT COUNT(*) AS total FROM crm_contacts').first(),
      database.prepare('SELECT COUNT(*) AS total FROM crm_companies').first(),
      database.prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(value_minor), 0) AS value_minor
         FROM crm_opportunities WHERE stage NOT IN ('won', 'lost')`
      ).first(),
      database.prepare(
        `SELECT stage, COUNT(*) AS total, COALESCE(SUM(value_minor), 0) AS value_minor
         FROM crm_opportunities GROUP BY stage ORDER BY stage`
      ).all(),
      database.prepare(
        `SELECT COUNT(*) AS total FROM crm_tasks WHERE status IN ('open', 'in_progress')`
      ).first(),
      database.prepare(
        `SELECT COUNT(*) AS total FROM crm_tasks
         WHERE status IN ('open', 'in_progress') AND due_at != '' AND due_at < ?`
      ).bind(new Date().toISOString()).first(),
      database.prepare(
        `SELECT a.id, a.actor_email, a.activity_type, a.subject, a.created_at,
                c.full_name AS contact_name, o.title AS opportunity_title
         FROM crm_activities a
         LEFT JOIN crm_contacts c ON c.id = a.contact_id
         LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
         ORDER BY a.created_at DESC LIMIT 8`
      ).all(),
      database.prepare('SELECT COUNT(*) AS total FROM consultation_leads').first(),
    ]);
  return {
    admin: { email: admin.email, role: admin.role },
    contacts: contacts.total,
    companies: companies.total,
    openOpportunities: openOpportunities.total,
    pipelineValueMinor: openOpportunities.value_minor,
    openTasks: tasks.total,
    overdueTasks: overdue.total,
    consultationLeads: leadCount.total,
    pipeline: pipeline.results,
    recentActivities: recentActivities.results,
  };
}

async function createContact(database, admin, data, now) {
  const fullName = text(data.full_name, 'Contact name', 200, { required: true });
  const contactEmail = email(data.email ?? '');
  const phone = text(data.phone ?? '', 'Phone', 60);
  const jobTitle = text(data.job_title ?? '', 'Job title', 120);
  const source = text(data.source ?? 'manual', 'Source', 80, { required: true });
  const status = enumValue(data.status ?? 'lead', CONTACT_STATUSES, 'Contact status');
  const notes = text(data.notes ?? '', 'Notes', 5000);
  const companyName = text(data.company ?? '', 'Company', 200);
  const companyId = companyName ? crypto.randomUUID() : null;
  const contactId = crypto.randomUUID();
  const statements = [];

  if (companyName) {
    statements.push(
      database.prepare(
        `INSERT OR IGNORE INTO crm_companies
          (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`
      ).bind(companyId, companyName, now, now)
    );
    statements.push(
      database.prepare(
        `INSERT INTO crm_contacts
          (id, company_id, full_name, email, phone, job_title, source, status, notes, created_at, updated_at)
         SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM crm_companies WHERE name = ? COLLATE NOCASE`
      ).bind(contactId, fullName, contactEmail, phone, jobTitle, source, status, notes, now, now, companyName)
    );
  } else {
    statements.push(
      database.prepare(
        `INSERT INTO crm_contacts
          (id, company_id, full_name, email, phone, job_title, source, status, notes, created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(contactId, fullName, contactEmail, phone, jobTitle, source, status, notes, now, now)
    );
  }
  statements.push(
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'create', 'contact', ?, ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, contactId, JSON.stringify({ full_name: fullName }), now)
  );
  await database.batch(statements);
  return { id: contactId };
}

async function createOpportunity(database, admin, data, now, configuredOwnerEmail) {
  const title = text(data.title, 'Opportunity title', 200, { required: true });
  const companyName = text(data.company ?? '', 'Company', 200);
  const companyId = companyName ? crypto.randomUUID() : null;
  const contactId = text(data.contact_id ?? '', 'Contact ID', 64);
  if (contactId && !(await lookup(database, contactId, 'crm_contacts'))) {
    throw new CrmRequestError('Contact not found.', 404);
  }
  const valueMinor = integer(data.value_minor, 'Opportunity value', 0, 1_000_000_000_000);
  const currency = text(data.currency ?? 'USD', 'Currency', 3, { required: true }).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new CrmRequestError('Currency must be a three-letter ISO code.');
  }
  const stage = enumValue(data.stage ?? 'prospecting', OPPORTUNITY_STAGES, 'Opportunity stage');
  const probability = integer(data.probability, 'Probability', 0, 100, stage === 'won' ? 100 : 10);
  const expectedCloseDate = dateValue(data.expected_close_date ?? '', 'Expected close date');
  const ownerEmail = ['owner', 'admin'].includes(admin.role)
    ? await validateTeamAssignee(
      database,
      email(data.owner_email ?? admin.email, 'Owner email') || admin.email,
      configuredOwnerEmail,
      'Opportunity owner'
    )
    : admin.email;
  const notes = text(data.notes ?? '', 'Notes', 5000);
  const id = crypto.randomUUID();
  const statements = [];
  if (companyName) {
    statements.push(
      database.prepare(
        `INSERT OR IGNORE INTO crm_companies
          (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`
      ).bind(companyId, companyName, now, now)
    );
    statements.push(
      database.prepare(
        `INSERT INTO crm_opportunities
          (id, title, company_id, contact_id, value_minor, currency, stage, probability,
           expected_close_date, owner_email, notes, created_at, updated_at)
         SELECT ?, ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         FROM crm_companies WHERE name = ? COLLATE NOCASE`
      ).bind(
        id, title, contactId || null, valueMinor, currency, stage, probability,
        expectedCloseDate, ownerEmail, notes, now, now, companyName
      )
    );
  } else {
    statements.push(
      database.prepare(
        `INSERT INTO crm_opportunities
          (id, title, company_id, contact_id, value_minor, currency, stage, probability,
           expected_close_date, owner_email, notes, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id, title, contactId || null, valueMinor, currency, stage, probability,
        expectedCloseDate, ownerEmail, notes, now, now
      )
    );
  }
  statements.push(
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'create', 'opportunity', ?, ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ title, stage, value_minor: valueMinor }), now)
  );
  await database.batch(statements);
  return { id };
}

async function createTask(database, admin, data, now, ownerEmail) {
  const title = text(data.title, 'Task title', 200, { required: true });
  const description = text(data.description ?? '', 'Description', 5000);
  const dueAt = dateValue(data.due_at ?? '', 'Due date');
  const status = enumValue(data.status ?? 'open', TASK_STATUSES, 'Task status');
  const priority = enumValue(data.priority ?? 'normal', TASK_PRIORITIES, 'Task priority');
  const contactId = text(data.contact_id ?? '', 'Contact ID', 64);
  const opportunityId = text(data.opportunity_id ?? '', 'Opportunity ID', 64);
  if (contactId && !(await lookup(database, contactId, 'crm_contacts'))) {
    throw new CrmRequestError('Contact not found.', 404);
  }
  if (opportunityId && !(await lookup(database, opportunityId, 'crm_opportunities'))) {
    throw new CrmRequestError('Opportunity not found.', 404);
  }
  let assignedTo = admin.email;
  if (['owner', 'admin'].includes(admin.role)) {
    assignedTo = email(data.assigned_to ?? admin.email, 'Assignee') || admin.email;
    if (assignedTo && assignedTo !== ownerEmail) {
      const { env } = await getCloudflareContext({ async: true });
      const assignedUser = await env.DB
        .prepare('SELECT email FROM admin_users WHERE email = ? AND is_active = 1')
        .bind(assignedTo)
        .first();
      if (!assignedUser) throw new CrmRequestError('Assignee must be an active admin team member.');
    }
  }
  const id = crypto.randomUUID();
  await database.batch([
    database.prepare(
      `INSERT INTO crm_tasks
        (id, title, description, due_at, status, priority, assigned_to, contact_id,
         opportunity_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, title, description, dueAt, status, priority, assignedTo,
      contactId || null, opportunityId || null, admin.email, now, now
    ),
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'create', 'task', ?, ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ title, assigned_to: assignedTo }), now),
  ]);
  return { id };
}

async function createActivity(database, admin, data, now) {
  const activityType = enumValue(data.activity_type, ACTIVITY_TYPES, 'Activity type');
  const subject = text(data.subject, 'Subject', 200, { required: true });
  const body = text(data.body ?? '', 'Activity notes', 5000);
  const contactId = text(data.contact_id ?? '', 'Contact ID', 64);
  const opportunityId = text(data.opportunity_id ?? '', 'Opportunity ID', 64);
  if (!contactId && !opportunityId) {
    throw new CrmRequestError('Link the activity to a contact or opportunity.');
  }
  if (contactId && !(await lookup(database, contactId, 'crm_contacts'))) {
    throw new CrmRequestError('Contact not found.', 404);
  }
  if (opportunityId && !(await lookup(database, opportunityId, 'crm_opportunities'))) {
    throw new CrmRequestError('Opportunity not found.', 404);
  }
  const id = crypto.randomUUID();
  await database.batch([
    database.prepare(
      `INSERT INTO crm_activities
        (id, actor_email, activity_type, subject, body, contact_id, opportunity_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, admin.email, activityType, subject, body, contactId || null, opportunityId || null, now),
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'create', 'activity', ?, ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ activity_type: activityType, subject }), now),
  ]);
  return { id };
}

async function createTeamMember(database, admin, data, now, ownerEmail) {
  const memberEmail = email(data.email, 'Team member email');
  if (!memberEmail) throw new CrmRequestError('Team member email is required.');
  if (memberEmail === ownerEmail) {
    throw new CrmRequestError('The configured owner always has the owner role.');
  }
  const role = enumValue(data.role, TEAM_ROLES, 'Team role');
  const displayName = text(data.display_name ?? '', 'Display name', 200);
  await database.batch([
    database.prepare(
      `INSERT INTO admin_users
        (email, display_name, role, is_active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET
         display_name = excluded.display_name, role = excluded.role,
         is_active = 1, updated_at = excluded.updated_at`
    ).bind(memberEmail, displayName, role, admin.email, now, now),
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'upsert', 'admin_user', ?, ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, memberEmail, JSON.stringify({ role }), now),
  ]);
  return { email: memberEmail, role };
}

async function importContacts(database, admin, data, now) {
  const csv = text(data.csv, 'CSV content', 900_000, { required: true }).replace(/^\uFEFF/, '');
  const rows = parseCsv(csv);
  if (rows.length < 2) {
    throw new CrmRequestError('CSV must include a header and at least one contact.');
  }
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const expected = ['full_name', 'email', 'phone', 'company', 'job_title', 'source', 'status', 'notes'];
  if (headers.join(',') !== expected.join(',')) {
    throw new CrmRequestError(`CSV columns must be: ${expected.join(', ')}.`);
  }
  if (rows.length - 1 > MAX_CSV_ROWS) {
    throw new CrmRequestError(`CSV import is limited to ${MAX_CSV_ROWS} contacts per request.`);
  }
  const contacts = rows.slice(1).map((values, index) => {
    if (values.length !== expected.length) {
      throw new CrmRequestError(`CSV row ${index + 2} has the wrong number of columns.`);
    }
    return Object.fromEntries(expected.map((header, column) => [header, values[column]]));
  });
  const seenEmails = new Set();
  const statements = [];
  const ids = [];
  for (const [index, row] of contacts.entries()) {
    const name = text(row.full_name, `Row ${index + 2} contact name`, 200, { required: true });
    const contactEmail = email(row.email);
    if (contactEmail && seenEmails.has(contactEmail)) {
      throw new CrmRequestError(`CSV contains a duplicate email on row ${index + 2}.`);
    }
    if (contactEmail) seenEmails.add(contactEmail);
    const phone = text(row.phone, `Row ${index + 2} phone`, 60);
    const company = text(row.company, `Row ${index + 2} company`, 200);
    const jobTitle = text(row.job_title, `Row ${index + 2} job title`, 120);
    const source = text(row.source || 'import', `Row ${index + 2} source`, 80, { required: true });
    const status = enumValue(row.status || 'lead', CONTACT_STATUSES, `Row ${index + 2} status`);
    const notes = text(row.notes, `Row ${index + 2} notes`, 5000);
    const id = crypto.randomUUID();
    ids.push(id);
    if (company) {
      statements.push(
        database.prepare(
          `INSERT OR IGNORE INTO crm_companies (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), company, now, now)
      );
      statements.push(
        database.prepare(
          `INSERT INTO crm_contacts
            (id, company_id, full_name, email, phone, job_title, source, status, notes, created_at, updated_at)
           SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM crm_companies WHERE name = ? COLLATE NOCASE`
        ).bind(id, name, contactEmail, phone, jobTitle, source, status, notes, now, now, company)
      );
    } else {
      statements.push(
        database.prepare(
          `INSERT INTO crm_contacts
            (id, company_id, full_name, email, phone, job_title, source, status, notes, created_at, updated_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(id, name, contactEmail, phone, jobTitle, source, status, notes, now, now)
      );
    }
  }
  statements.push(
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, ?, 'import', 'contacts', '', ?, ?)`
    ).bind(crypto.randomUUID(), admin.email, JSON.stringify({ count: contacts.length }), now)
  );
  await database.batch(statements);
  return { imported: ids.length };
}

async function handleGet(request, admin, database) {
  const url = new URL(request.url);
  const resource = url.searchParams.get('resource') || 'summary';
  if (resource === 'summary') return adminJson(await summary(database, admin));

  if (resource === 'audit' && admin.role !== 'owner') {
    return adminJson({ error: 'Your admin role does not allow audit-log access.' }, { status: 403 });
  }
  const pagination = pageOptions(url);

  if (resource === 'team') {
    const { env } = await getCloudflareContext({ async: true });
    const ownerEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
    const members = await database
      .prepare(
        `SELECT email, display_name, role, is_active, created_by, created_at, updated_at
         FROM admin_users ORDER BY email`
      )
      .all();
    const owner = ownerEmail
      ? [{ email: ownerEmail, display_name: '', role: 'owner', is_active: 1, created_by: '', created_at: '', updated_at: '' }]
      : [];
    return adminJson({ items: [...owner, ...members.results], page: 1, limit: 500, total: owner.length + members.results.length });
  }

  if (resource === 'audit') {
    const [count, result] = await Promise.all([
      database.prepare('SELECT COUNT(*) AS total FROM admin_audit_log').first(),
      database.prepare(
        `SELECT id, actor_email, action, entity_type, entity_id, metadata, created_at
         FROM admin_audit_log ORDER BY created_at DESC LIMIT ? OFFSET ?`
      ).bind(pagination.limit, pagination.offset).all(),
    ]);
    return adminJson({ items: result.results, ...pagination, total: count.total });
  }

  if (resource === 'export_contacts' || resource === 'export_opportunities') {
    if (!['owner', 'admin'].includes(admin.role)) {
      return adminJson({ error: 'Only owners and admins can export CRM records.' }, { status: 403 });
    }
    const rows = resource === 'export_contacts'
      ? (await database.prepare(
        `SELECT c.full_name, c.email, c.phone, co.name AS company, c.job_title,
                c.source, c.status, c.notes
         FROM crm_contacts c LEFT JOIN crm_companies co ON co.id = c.company_id
         ORDER BY c.full_name LIMIT 10000`
      ).all()).results
      : (await database.prepare(
        `SELECT o.title, co.name AS company, c.full_name AS contact, o.value_minor,
                o.currency, o.stage, o.probability, o.expected_close_date, o.owner_email, o.notes
         FROM crm_opportunities o
         LEFT JOIN crm_companies co ON co.id = o.company_id
         LEFT JOIN crm_contacts c ON c.id = o.contact_id
         ORDER BY o.updated_at DESC LIMIT 10000`
      ).all()).results;
    const columns = resource === 'export_contacts'
      ? ['full_name', 'email', 'phone', 'company', 'job_title', 'source', 'status', 'notes']
      : ['title', 'company', 'contact', 'value_minor', 'currency', 'stage', 'probability', 'expected_close_date', 'owner_email', 'notes'];
    const filename = `${resource === 'export_contacts' ? 'contacts' : 'opportunities'}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(toCsv(columns, rows), {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return adminJson(await listResource(database, resource, url, pagination, admin));
}

async function handlePost(request, admin, database, resource) {
  const body = await getBody(request);
  const now = new Date().toISOString();
  let result;

  if (resource === 'contacts') {
    result = await createContact(database, admin, body, now);
  } else if (resource === 'companies') {
    const name = text(body.name, 'Company name', 200, { required: true });
    const website = text(body.website ?? '', 'Website', 300);
    const industry = text(body.industry ?? '', 'Industry', 120);
    const notes = text(body.notes ?? '', 'Notes', 5000);
    const id = crypto.randomUUID();
    await database.batch([
      database.prepare(
        `INSERT INTO crm_companies
          (id, name, website, industry, notes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
         ON CONFLICT(name) DO UPDATE SET website = excluded.website,
           industry = excluded.industry, notes = excluded.notes,
           status = 'active', updated_at = excluded.updated_at`
      ).bind(id, name, website, industry, notes, now, now),
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         VALUES (?, ?, 'upsert', 'company', ?, ?, ?)`
      ).bind(crypto.randomUUID(), admin.email, name, JSON.stringify({ name, industry }), now),
    ]);
    result = await database.prepare('SELECT id FROM crm_companies WHERE name = ? COLLATE NOCASE').bind(name).first();
  } else if (resource === 'opportunities') {
    const { env } = await getCloudflareContext({ async: true });
    result = await createOpportunity(database, admin, body, now, env.ADMIN_EMAIL?.trim().toLowerCase());
  } else if (resource === 'tasks') {
    const { env } = await getCloudflareContext({ async: true });
    result = await createTask(database, admin, body, now, env.ADMIN_EMAIL?.trim().toLowerCase());
  } else if (resource === 'activities') {
    result = await createActivity(database, admin, body, now);
  } else if (resource === 'team') {
    if (admin.role !== 'owner') {
      return adminJson({ error: 'Only the configured owner can manage admin accounts.' }, { status: 403 });
    }
    const { env } = await getCloudflareContext({ async: true });
    result = await createTeamMember(database, admin, body, now, env.ADMIN_EMAIL?.trim().toLowerCase());
  } else if (resource === 'import_contacts') {
    if (!['owner', 'admin'].includes(admin.role)) {
      return adminJson({ error: 'Only owners and admins can import contacts.' }, { status: 403 });
    }
    result = await importContacts(database, admin, body, now);
  } else {
    return adminJson({ error: 'Unknown CRM resource.' }, { status: 400 });
  }

  return adminJson(result, { status: 201 });
}

async function handlePatch(request, admin, database) {
  const body = await getBody(request);
  const url = new URL(request.url);
  const resource = url.searchParams.get('resource');
  const id = text(url.searchParams.get('id') || '', 'Record ID', 64, { required: true });
  const now = new Date().toISOString();

  if (resource === 'contacts') {
    const current = await database.prepare('SELECT id FROM crm_contacts WHERE id = ?').bind(id).first();
    if (!current) return adminJson({ error: 'Contact not found.' }, { status: 404 });
    const fullName = text(body.full_name, 'Contact name', 200, { required: true });
    const contactEmail = email(body.email ?? '');
    const phone = text(body.phone ?? '', 'Phone', 60);
    const jobTitle = text(body.job_title ?? '', 'Job title', 120);
    const status = enumValue(body.status, CONTACT_STATUSES, 'Contact status');
    const notes = text(body.notes ?? '', 'Notes', 5000);
    const companyName = text(body.company ?? '', 'Company', 200);
    const statements = [];
    if (companyName) {
      statements.push(
        database.prepare(
          `INSERT OR IGNORE INTO crm_companies (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), companyName, now, now)
      );
    }
    statements.push(
      database.prepare(
        `UPDATE crm_contacts SET full_name = ?, email = ?, phone = ?, job_title = ?,
           status = ?, notes = ?, company_id = (
             SELECT id FROM crm_companies WHERE name = ? COLLATE NOCASE LIMIT 1
           ), updated_at = ? WHERE id = ?`
      ).bind(fullName, contactEmail, phone, jobTitle, status, notes, companyName, now, id)
    );
    statements.push(
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         VALUES (?, ?, 'update', 'contact', ?, ?, ?)`
      ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ status }), now)
    );
    await database.batch(statements);
  } else if (resource === 'companies') {
    const name = text(body.name, 'Company name', 200, { required: true });
    const website = text(body.website ?? '', 'Website', 300);
    const industry = text(body.industry ?? '', 'Industry', 120);
    const notes = text(body.notes ?? '', 'Notes', 5000);
    const status = enumValue(body.status, new Set(['active', 'inactive']), 'Company status');
    const duplicate = await database.prepare(
      'SELECT id FROM crm_companies WHERE name = ? COLLATE NOCASE AND id != ?'
    ).bind(name, id).first();
    if (duplicate) throw new CrmRequestError('A company with that name already exists.', 409);
    const result = await database.batch([
      database.prepare(
        `UPDATE crm_companies SET name = ?, website = ?, industry = ?, notes = ?,
          status = ?, updated_at = ? WHERE id = ?`
      ).bind(name, website, industry, notes, status, now, id),
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         SELECT ?, ?, 'update', 'company', ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM crm_companies WHERE id = ?)`
      ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ name, status }), now, id),
    ]);
    if (!result[0].meta.changes) return adminJson({ error: 'Company not found.' }, { status: 404 });
  } else if (resource === 'opportunities') {
    const current = admin.role === 'agent'
      ? await database.prepare(
        'SELECT id FROM crm_opportunities WHERE id = ? AND owner_email = ?'
      ).bind(id, admin.email).first()
      : await lookup(database, id, 'crm_opportunities');
    if (!current) {
      return adminJson({ error: 'Opportunity not found.' }, { status: 404 });
    }
    const title = text(body.title, 'Opportunity title', 200, { required: true });
    const companyName = text(body.company ?? '', 'Company', 200);
    const contactId = text(body.contact_id ?? '', 'Contact ID', 64);
    if (contactId && !(await lookup(database, contactId, 'crm_contacts'))) {
      return adminJson({ error: 'Contact not found.' }, { status: 404 });
    }
    const stage = enumValue(body.stage, OPPORTUNITY_STAGES, 'Opportunity stage');
    const valueMinor = integer(body.value_minor, 'Opportunity value', 0, 1_000_000_000_000);
    const currency = text(body.currency, 'Currency', 3, { required: true }).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new CrmRequestError('Currency must be a three-letter ISO code.');
    }
    const probability = integer(body.probability, 'Probability', 0, 100);
    const closeDate = dateValue(body.expected_close_date ?? '', 'Expected close date');
    const notes = text(body.notes ?? '', 'Notes', 5000);
    const { env } = await getCloudflareContext({ async: true });
    const ownerEmail = ['owner', 'admin'].includes(admin.role)
      ? await validateTeamAssignee(
        database,
        email(body.owner_email ?? admin.email, 'Owner email') || admin.email,
        env.ADMIN_EMAIL?.trim().toLowerCase(),
        'Opportunity owner'
      )
      : admin.email;
    const statements = [];
    if (companyName) {
      statements.push(
        database.prepare(
          `INSERT OR IGNORE INTO crm_companies (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), companyName, now, now)
      );
    }
    statements.push(
      database.prepare(
        `UPDATE crm_opportunities SET title = ?, company_id = (
          SELECT id FROM crm_companies WHERE name = ? COLLATE NOCASE LIMIT 1
         ), contact_id = ?, value_minor = ?, currency = ?, stage = ?, probability = ?,
         expected_close_date = ?, owner_email = ?, notes = ?, updated_at = ? WHERE id = ?`
      ).bind(
        title, companyName, contactId || null, valueMinor, currency, stage,
        probability, closeDate, ownerEmail, notes, now, id
      )
    );
    statements.push(
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         VALUES (?, ?, 'update', 'opportunity', ?, ?, ?)`
      ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ title, stage, value_minor: valueMinor }), now)
    );
    await database.batch(statements);
  } else if (resource === 'tasks') {
    if (!await lookup(database, id, 'crm_tasks')) {
      return adminJson({ error: 'Task not found.' }, { status: 404 });
    }
    const title = text(body.title, 'Task title', 200, { required: true });
    const description = text(body.description ?? '', 'Description', 5000);
    const dueAt = dateValue(body.due_at ?? '', 'Due date');
    const status = enumValue(body.status, TASK_STATUSES, 'Task status');
    const priority = enumValue(body.priority, TASK_PRIORITIES, 'Task priority');
    let assignedTo = admin.email;
    if (['owner', 'admin'].includes(admin.role)) {
      assignedTo = email(body.assigned_to ?? admin.email, 'Assignee') || admin.email;
      const { env } = await getCloudflareContext({ async: true });
      if (assignedTo !== env.ADMIN_EMAIL?.trim().toLowerCase()) {
        assignedTo = await validateTeamAssignee(
          database,
          assignedTo,
          env.ADMIN_EMAIL?.trim().toLowerCase(),
          'Assignee'
        );
      }
    } else {
      const ownedTask = await database
        .prepare('SELECT id FROM crm_tasks WHERE id = ? AND assigned_to = ?')
        .bind(id, admin.email)
        .first();
      if (!ownedTask) return adminJson({ error: 'You can only update tasks assigned to you.' }, { status: 403 });
    }
    await database.batch([
      database.prepare(
        `UPDATE crm_tasks SET title = ?, description = ?, due_at = ?, status = ?,
          priority = ?, assigned_to = ?, updated_at = ? WHERE id = ?`
      ).bind(title, description, dueAt, status, priority, assignedTo, now, id),
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         VALUES (?, ?, 'update', 'task', ?, ?, ?)`
      ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ status, assigned_to: assignedTo }), now),
    ]);
  } else if (resource === 'team') {
    if (admin.role !== 'owner') {
      return adminJson({ error: 'Only the configured owner can manage admin accounts.' }, { status: 403 });
    }
    const { env } = await getCloudflareContext({ async: true });
    const ownerEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
    if (id.toLowerCase() === ownerEmail) {
      return adminJson({ error: 'The configured owner account cannot be modified here.' }, { status: 400 });
    }
    const role = enumValue(body.role, TEAM_ROLES, 'Team role');
    const isActive = body.is_active === true ? 1 : body.is_active === false ? 0 : null;
    if (isActive === null) {
      throw new CrmRequestError('Account active status must be true or false.');
    }
    const displayName = text(body.display_name ?? '', 'Display name', 200);
    const updated = await database.batch([
      database.prepare(
        `UPDATE admin_users SET role = ?, is_active = ?, display_name = ?, updated_at = ?
         WHERE email = ?`
      ).bind(role, isActive, displayName, now, id),
      database.prepare(
        `INSERT INTO admin_audit_log
          (id, actor_email, action, entity_type, entity_id, metadata, created_at)
         SELECT ?, ?, 'update', 'admin_user', ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM admin_users WHERE email = ? COLLATE NOCASE)`
      ).bind(crypto.randomUUID(), admin.email, id, JSON.stringify({ role, is_active: Boolean(isActive) }), now, id),
    ]);
    if (!updated[0].meta.changes) return adminJson({ error: 'Team member not found.' }, { status: 404 });
  } else {
    return adminJson({ error: 'Unknown CRM resource.' }, { status: 400 });
  }

  return adminJson({ success: true });
}

async function handleDelete(request, admin, database) {
  const url = new URL(request.url);
  const resource = url.searchParams.get('resource');
  const id = text(url.searchParams.get('id') || '', 'Record ID', 64, { required: true });
  const now = new Date().toISOString();
  const operations = {
    contacts: {
      table: 'crm_contacts', update: "status = 'inactive'", action: 'archive', entity: 'contact',
      notFound: 'Contact not found.',
    },
    companies: {
      table: 'crm_companies', update: "status = 'inactive'", action: 'archive', entity: 'company',
      notFound: 'Company not found.',
    },
    opportunities: {
      table: 'crm_opportunities', update: "stage = 'lost'", action: 'close_lost', entity: 'opportunity',
      notFound: 'Opportunity not found.',
    },
    tasks: {
      table: 'crm_tasks', update: "status = 'cancelled'", action: 'cancel', entity: 'task',
      notFound: 'Task not found.',
    },
  };
  const operation = operations[resource];
  if (!operation) {
    return adminJson({ error: 'This CRM record cannot be deleted.' }, { status: 400 });
  }
  const results = await database.batch([
    database.prepare(
      `UPDATE ${operation.table} SET ${operation.update}, updated_at = ? WHERE id = ?`
    ).bind(now, id),
    database.prepare(
      `INSERT INTO admin_audit_log
        (id, actor_email, action, entity_type, entity_id, metadata, created_at)
       SELECT ?, ?, ?, ?, ?, '{}', ?
       WHERE EXISTS (SELECT 1 FROM ${operation.table} WHERE id = ?)`
    ).bind(crypto.randomUUID(), admin.email, operation.action, operation.entity, id, now, id),
  ]);
  if (!results[0].meta.changes) {
    return adminJson({ error: operation.notFound }, { status: 404 });
  }
  return adminJson({ success: true });
}

async function handle(request, method) {
  try {
    const url = new URL(request.url);
    const resource = url.searchParams.get('resource') || '';
    const ownerOnly = resource === 'team' || resource === 'audit';
    const mutation = method !== 'GET';
    const authorization = await authorizeAdminRequest(request, {
      roles: ownerOnly ? ['owner'] : mutation ? ['owner', 'admin', 'agent'] : ['owner', 'admin', 'agent', 'viewer'],
      mutation,
    });
    if (authorization.response) return authorization.response;

    const { env } = await getCloudflareContext({ async: true });
    if (!env.DB) throw new Error('The Cloudflare D1 binding "DB" is not configured.');

    if (method === 'GET') return await handleGet(request, authorization.admin, env.DB);
    if (method === 'POST') return await handlePost(request, authorization.admin, env.DB, resource);
    if (method === 'PATCH') return await handlePatch(request, authorization.admin, env.DB);
    if (method === 'DELETE' && !['owner', 'admin'].includes(authorization.admin.role)) {
      return adminJson({ error: 'Only owners and admins can archive CRM records.' }, { status: 403 });
    }
    return await handleDelete(request, authorization.admin, env.DB);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return adminJson({ error: 'Request body must be valid JSON.' }, { status: 400 });
    }
    if (error instanceof CrmRequestError) {
      return adminJson({ error: error.message }, { status: error.status });
    }
    console.error(`Admin CRM ${method} request failed:`, error);
    return adminJson({ error: 'Could not complete the CRM request.' }, { status: 500 });
  }
}

export async function GET(request) {
  return handle(request, 'GET');
}

export async function POST(request) {
  return handle(request, 'POST');
}

export async function PATCH(request) {
  return handle(request, 'PATCH');
}

export async function DELETE(request) {
  return handle(request, 'DELETE');
}
