CREATE TABLE IF NOT EXISTS crm_companies (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  website TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_companies_name
  ON crm_companies(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS crm_contacts (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT REFERENCES crm_companies(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'lead'
    CHECK (status IN ('lead', 'active', 'customer', 'inactive')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_name
  ON crm_contacts(full_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_email
  ON crm_contacts(email COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_company
  ON crm_contacts(company_id);

CREATE TABLE IF NOT EXISTS crm_opportunities (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  company_id TEXT REFERENCES crm_companies(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
  value_minor INTEGER NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD'
    CHECK (length(currency) = 3 AND currency = upper(currency)),
  stage TEXT NOT NULL DEFAULT 'prospecting'
    CHECK (stage IN ('prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
  probability INTEGER NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
  expected_close_date TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_stage
  ON crm_opportunities(stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_owner
  ON crm_opportunities(owner_email COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS crm_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high')),
  assigned_to TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
  opportunity_id TEXT REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_tasks_status_due
  ON crm_tasks(status, due_at);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_assigned
  ON crm_tasks(assigned_to COLLATE NOCASE, status);

CREATE TABLE IF NOT EXISTS crm_activities (
  id TEXT PRIMARY KEY NOT NULL,
  actor_email TEXT NOT NULL COLLATE NOCASE,
  activity_type TEXT NOT NULL
    CHECK (activity_type IN ('note', 'call', 'email', 'meeting')),
  subject TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
  opportunity_id TEXT REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_activities_created
  ON crm_activities(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_contact
  ON crm_activities(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_users (
  email TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'agent', 'viewer')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  actor_email TEXT NOT NULL COLLATE NOCASE,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  metadata TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(metadata)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON admin_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
  ON admin_audit_log(actor_email COLLATE NOCASE, created_at DESC);

INSERT OR IGNORE INTO crm_companies
  (id, name, industry, created_at, updated_at)
SELECT lower(hex(randomblob(16))), company_name, COALESCE(industry, ''),
       MIN(created_at), MAX(created_at)
FROM consultation_leads
WHERE trim(company_name) != ''
GROUP BY company_name COLLATE NOCASE;

INSERT OR IGNORE INTO crm_contacts
  (id, company_id, full_name, email, phone, source, status, notes, created_at, updated_at)
SELECT lead.id, company.id, lead.full_name, lead.work_email, lead.phone_number,
       'website', 'lead', lead.notes, lead.created_at, lead.created_at
FROM consultation_leads AS lead
LEFT JOIN crm_companies AS company
  ON company.name = lead.company_name COLLATE NOCASE;

INSERT OR IGNORE INTO crm_opportunities
  (id, title, company_id, contact_id, stage, owner_email, notes, created_at, updated_at)
SELECT lower(hex(randomblob(16))),
       lead.service_required || ' - ' || lead.company_name,
       company.id, lead.id, 'prospecting', '', lead.notes,
       lead.created_at, lead.created_at
FROM consultation_leads AS lead
LEFT JOIN crm_companies AS company
  ON company.name = lead.company_name COLLATE NOCASE;

CREATE TRIGGER IF NOT EXISTS trg_consultation_lead_to_crm
AFTER INSERT ON consultation_leads
BEGIN
  INSERT OR IGNORE INTO crm_companies
    (id, name, industry, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), NEW.company_name, COALESCE(NEW.industry, ''),
         NEW.created_at, NEW.created_at
  WHERE trim(NEW.company_name) != '';

  INSERT OR IGNORE INTO crm_contacts
    (id, company_id, full_name, email, phone, source, status, notes, created_at, updated_at)
  VALUES (
    NEW.id,
    (SELECT id FROM crm_companies WHERE name = NEW.company_name COLLATE NOCASE),
    NEW.full_name, NEW.work_email, NEW.phone_number, 'website', 'lead', NEW.notes,
    NEW.created_at, NEW.created_at
  );

  INSERT OR IGNORE INTO crm_opportunities
    (id, title, company_id, contact_id, stage, owner_email, notes, created_at, updated_at)
  VALUES (
    lower(hex(randomblob(16))),
    trim(NEW.service_required || ' - ' || NEW.company_name),
    (SELECT id FROM crm_companies WHERE name = NEW.company_name COLLATE NOCASE),
    NEW.id, 'prospecting', '', NEW.notes, NEW.created_at, NEW.created_at
  );
END;
