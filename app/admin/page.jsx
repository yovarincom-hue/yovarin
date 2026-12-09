'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownToLine, Building2, Check, ChevronLeft, ChevronRight,
  CircleDollarSign, ClipboardList, ContactRound, Download, FileUp, LayoutDashboard,
  LoaderCircle, LogOut, Plus, Search, ShieldCheck, Users, X,
} from 'lucide-react';

const VIEWS = [
  ['overview', 'Overview', LayoutDashboard],
  ['contacts', 'Contacts', ContactRound],
  ['companies', 'Companies', Building2],
  ['opportunities', 'Pipeline', CircleDollarSign],
  ['tasks', 'Tasks', ClipboardList],
  ['activities', 'Activity', Activity],
  ['leads', 'Website leads', Users],
  ['newsletter', 'Newsletter', FileUp],
  ['reports', 'Reports', ArrowDownToLine],
  ['team', 'Team', ShieldCheck],
  ['audit', 'Audit log', Activity],
];

const EMPTY_CONTACT = {
  full_name: '', email: '', phone: '', company: '', job_title: '',
  source: 'manual', status: 'lead', notes: '',
};
const EMPTY_COMPANY = { name: '', website: '', industry: '', notes: '' };
const EMPTY_OPPORTUNITY = {
  title: '', company: '', contact_id: '', value: '', currency: 'USD',
  stage: 'prospecting', probability: '10', expected_close_date: '',
  owner_email: '', notes: '',
};
const EMPTY_TASK = {
  title: '', description: '', due_at: '', priority: 'normal',
  assigned_to: '', contact_id: '', opportunity_id: '',
};
const EMPTY_ACTIVITY = {
  activity_type: 'note', subject: '', body: '', contact_id: '', opportunity_id: '',
};

async function api(url, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json()
    : null;
  if (!response.ok) {
    throw new Error(result?.error || `Request failed (${response.status}).`);
  }
  return result;
}

function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function datetimeLocalValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function money(valueMinor, currency = 'USD') {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format((Number(valueMinor) || 0) / 100);
  } catch {
    return `${currency} ${((Number(valueMinor) || 0) / 100).toFixed(2)}`;
  }
}

function Field({ label, children }) {
  return (
    <label className="grid gap-1.5 text-xs text-slate-400">
      <span>{label}</span>
      {children}
    </label>
  );
}

const inputClass = 'min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-gold-500';
const selectClass = `${inputClass} capitalize`;
const cellClass = 'px-4 py-3 align-top text-sm';
const headClass = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-400';

function Table({ headers, children, empty }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800">
      <table className="w-full min-w-[720px] text-left">
        <thead className="bg-slate-900"><tr>{headers.map((header) => <th className={headClass} key={header}>{header}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-800">
          {children || <tr><td className={`${cellClass} text-slate-500`} colSpan={headers.length}>{empty || 'No records found.'}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminPage() {
  const [view, setView] = useState('overview');
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [total, setTotal] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [references, setReferences] = useState({ contacts: [], opportunities: [], team: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null);
  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [companyForm, setCompanyForm] = useState(EMPTY_COMPANY);
  const [opportunityForm, setOpportunityForm] = useState(EMPTY_OPPORTUNITY);
  const [taskForm, setTaskForm] = useState(EMPTY_TASK);
  const [activityForm, setActivityForm] = useState(EMPTY_ACTIVITY);
  const [teamForm, setTeamForm] = useState({ email: '', display_name: '', role: 'agent' });

  const role = summary?.admin?.role || '';
  const visibleViews = useMemo(
    () => VIEWS.filter(([id]) => !['team', 'audit'].includes(id) || role === 'owner'),
    [role]
  );

  const loadSummary = useCallback(async () => {
    const data = await api('/api/admin/crm?resource=summary');
    setSummary(data);
  }, []);

  const loadResource = useCallback(async () => {
    if (['overview', 'reports'].includes(view)) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        resource: view,
        page: String(page),
        limit: String(limit),
      });
      if (search) params.set('search', search);
      if (filter) {
        if (view === 'opportunities') params.set('stage', filter);
        else params.set('status', filter);
      }
      const data = await api(`/api/admin/crm?${params.toString()}`);
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (loadError) {
      setError(loadError.message || 'Could not load CRM records.');
    } finally {
      setLoading(false);
    }
  }, [filter, limit, page, search, view]);

  useEffect(() => {
    api('/api/admin/crm?resource=summary')
      .then(setSummary)
      .catch((loadError) => setError(loadError.message || 'Could not load CRM dashboard.'))
      .finally(() => setLoading(false));
    Promise.all([
      api('/api/admin/crm?resource=contacts&limit=100'),
      api('/api/admin/crm?resource=opportunities&limit=100'),
    ]).then(([contacts, opportunities]) => {
      setReferences((current) => ({ ...current, contacts: contacts.items, opportunities: opportunities.items }));
    }).catch((loadError) => console.error('Could not load CRM record references:', loadError));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    loadResource();
  }, [loadResource]);

  async function refresh() {
    await Promise.all([loadSummary(), loadResource()]);
  }

  function chooseView(nextView) {
    setView(nextView);
    setPage(1);
    setFilter('');
    setSearchText('');
    setSearch('');
    setError('');
    setNotice('');
    setEditing(null);
  }

  async function save(resource, data, id = editing) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const params = new URLSearchParams({ resource });
      if (id) params.set('id', id);
      const response = await api(`/api/admin/crm?${params}`, {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(resource === 'opportunities'
          ? {
            ...data,
            value_minor: Math.round((Number(data.value) || 0) * 100),
            probability: Number(data.probability),
          }
          : data),
      });
      setNotice(id ? 'Changes saved.' : 'Record created.');
      setEditing(null);
      setContactForm(EMPTY_CONTACT);
      setCompanyForm(EMPTY_COMPANY);
      setOpportunityForm(EMPTY_OPPORTUNITY);
      setTaskForm(EMPTY_TASK);
      setActivityForm(EMPTY_ACTIVITY);
      await Promise.all([loadSummary(), loadResource()]);
      return response;
    } catch (saveError) {
      setError(saveError.message || 'Could not save this record.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function remove(resource, id) {
    if (!window.confirm('Archive or close this record?')) return;
    setError('');
    setNotice('');
    try {
      await api(`/api/admin/crm?resource=${resource}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setNotice('Record updated.');
      await Promise.all([loadSummary(), loadResource()]);
    } catch (removeError) {
      setError(removeError.message || 'Could not update this record.');
    }
  }

  async function updateLeadStatus(lead, status) {
    try {
      await api(`/api/admin/leads/${encodeURIComponent(lead.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadResource();
      setNotice('Lead status updated.');
    } catch (updateError) {
      setError(updateError.message || 'Could not update lead.');
    }
  }

  async function updateTaskStatus(task, status) {
    await save('tasks', { ...task, due_at: task.due_at || '', status }, task.id);
  }

  async function updateOpportunityStage(opportunity, stage) {
    await save('opportunities', {
      ...opportunity,
      value: String((opportunity.value_minor || 0) / 100),
      stage,
    }, opportunity.id);
  }

  async function createTeamMember(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api('/api/admin/crm?resource=team', { method: 'POST', body: JSON.stringify(teamForm) });
      setTeamForm({ email: '', display_name: '', role: 'agent' });
      setNotice('Team member added. Ensure Cloudflare Access allows their email.');
      await loadResource();
    } catch (createError) {
      setError(createError.message || 'Could not add team member.');
    } finally {
      setSaving(false);
    }
  }

  async function updateTeamMember(member) {
    try {
      await api(`/api/admin/crm?resource=team&id=${encodeURIComponent(member.email)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          role: member.role,
          is_active: Boolean(member.is_active),
          display_name: member.display_name,
        }),
      });
      setNotice('Team permissions updated.');
      await loadResource();
    } catch (updateError) {
      setError(updateError.message || 'Could not update team member.');
    }
  }

  async function importCsv(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSaving(true);
    setError('');
    try {
      if (file.size > 900_000) throw new Error('CSV must be smaller than 900 KB.');
      const csv = await file.text();
      const result = await api('/api/admin/crm?resource=import_contacts', {
        method: 'POST',
        body: JSON.stringify({ csv }),
      });
      setNotice(`Imported ${result.imported} contacts.`);
      await Promise.all([loadSummary(), loadResource()]);
    } catch (importError) {
      setError(importError.message || 'Could not import contacts.');
    } finally {
      setSaving(false);
    }
  }

  const contactOptions = references.contacts.map((contact) => (
    <option value={contact.id} key={contact.id}>{contact.full_name}{contact.company_name ? ` — ${contact.company_name}` : ''}</option>
  ));
  const opportunityOptions = references.opportunities.map((opportunity) => (
    <option value={opportunity.id} key={opportunity.id}>{opportunity.title}</option>
  ));

  function renderSearchAndFilters() {
    const statuses = view === 'contacts'
      ? ['lead', 'active', 'customer', 'inactive']
      : view === 'companies'
        ? ['active', 'inactive']
        : view === 'opportunities'
          ? ['prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
          : view === 'tasks'
            ? ['open', 'in_progress', 'done', 'cancelled']
            : view === 'leads'
              ? ['new', 'contacted', 'scheduled', 'closed']
              : [];
    return (
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={`Search ${view.replace('_', ' ')}…`}
            className={`${inputClass} w-full pl-9`}
            aria-label={`Search ${view}`}
          />
        </label>
        {statuses.length > 0 && (
          <select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }} className={selectClass} aria-label="Filter by status">
            <option value="">All statuses</option>
            {statuses.map((status) => <option value={status} key={status}>{status.replace('_', ' ')}</option>)}
          </select>
        )}
      </div>
    );
  }

  function renderForm() {
    if (view === 'contacts') {
      return (
        <form onSubmit={(event) => { event.preventDefault(); save('contacts', contactForm); }} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <h3 className="text-sm font-semibold text-slate-100 sm:col-span-2 lg:col-span-4">{editing ? 'Edit contact' : 'Add contact'}</h3>
          <Field label="Full name"><input className={inputClass} required maxLength={200} value={contactForm.full_name} onChange={(e) => setContactForm({ ...contactForm, full_name: e.target.value })} /></Field>
          <Field label="Email"><input className={inputClass} type="email" maxLength={320} value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputClass} maxLength={60} value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} /></Field>
          <Field label="Company"><input className={inputClass} maxLength={200} value={contactForm.company} onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })} /></Field>
          <Field label="Job title"><input className={inputClass} maxLength={120} value={contactForm.job_title} onChange={(e) => setContactForm({ ...contactForm, job_title: e.target.value })} /></Field>
          <Field label="Status"><select className={selectClass} value={contactForm.status} onChange={(e) => setContactForm({ ...contactForm, status: e.target.value })}>{['lead', 'active', 'customer', 'inactive'].map((status) => <option key={status}>{status}</option>)}</select></Field>
          <Field label="Source"><input className={inputClass} maxLength={80} value={contactForm.source} onChange={(e) => setContactForm({ ...contactForm, source: e.target.value })} /></Field>
          <Field label="Notes"><input className={inputClass} maxLength={5000} value={contactForm.notes} onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })} /></Field>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
            <button disabled={saving} className="rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">{saving ? 'Saving…' : editing ? 'Save contact' : 'Add contact'}</button>
            {editing && <button type="button" onClick={() => { setEditing(null); setContactForm(EMPTY_CONTACT); }} className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm">Cancel</button>}
          </div>
        </form>
      );
    }
    if (view === 'companies') {
      return (
        <form onSubmit={(event) => { event.preventDefault(); save('companies', companyForm); }} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-4">{editing ? 'Edit company' : 'Add company'}</h3>
          <Field label="Company name"><input className={inputClass} required maxLength={200} value={companyForm.name} onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })} /></Field>
          <Field label="Website"><input className={inputClass} maxLength={300} value={companyForm.website} onChange={(e) => setCompanyForm({ ...companyForm, website: e.target.value })} /></Field>
          <Field label="Industry"><input className={inputClass} maxLength={120} value={companyForm.industry} onChange={(e) => setCompanyForm({ ...companyForm, industry: e.target.value })} /></Field>
          <Field label="Notes"><input className={inputClass} maxLength={5000} value={companyForm.notes} onChange={(e) => setCompanyForm({ ...companyForm, notes: e.target.value })} /></Field>
          <div className="flex items-end gap-2"><button disabled={saving} className="rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950">{editing ? 'Save company' : 'Add company'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setCompanyForm(EMPTY_COMPANY); }} className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm">Cancel</button>}</div>
        </form>
      );
    }
    if (view === 'opportunities') {
      return (
        <form onSubmit={(event) => { event.preventDefault(); save('opportunities', opportunityForm); }} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-4">{editing ? 'Edit opportunity' : 'Add opportunity'}</h3>
          <Field label="Title"><input className={inputClass} required maxLength={200} value={opportunityForm.title} onChange={(e) => setOpportunityForm({ ...opportunityForm, title: e.target.value })} /></Field>
          <Field label="Company"><input className={inputClass} maxLength={200} value={opportunityForm.company} onChange={(e) => setOpportunityForm({ ...opportunityForm, company: e.target.value })} /></Field>
          <Field label="Contact"><select className={selectClass} value={opportunityForm.contact_id} onChange={(e) => setOpportunityForm({ ...opportunityForm, contact_id: e.target.value })}><option value="">No contact</option>{contactOptions}</select></Field>
          <Field label="Value"><input className={inputClass} type="number" min="0" step="0.01" value={opportunityForm.value} onChange={(e) => setOpportunityForm({ ...opportunityForm, value: e.target.value })} /></Field>
          <Field label="Currency"><input className={inputClass} maxLength={3} value={opportunityForm.currency} onChange={(e) => setOpportunityForm({ ...opportunityForm, currency: e.target.value.toUpperCase() })} /></Field>
          <Field label="Stage"><select className={selectClass} value={opportunityForm.stage} onChange={(e) => setOpportunityForm({ ...opportunityForm, stage: e.target.value })}>{['prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((stage) => <option key={stage}>{stage}</option>)}</select></Field>
          <Field label="Probability %"><input className={inputClass} type="number" min="0" max="100" value={opportunityForm.probability} onChange={(e) => setOpportunityForm({ ...opportunityForm, probability: e.target.value })} /></Field>
          <Field label="Expected close"><input className={inputClass} type="date" value={opportunityForm.expected_close_date} onChange={(e) => setOpportunityForm({ ...opportunityForm, expected_close_date: e.target.value })} /></Field>
          {['owner', 'admin'].includes(role) && <Field label="Owner email"><input className={inputClass} type="email" value={opportunityForm.owner_email || summary?.admin?.email} onChange={(e) => setOpportunityForm({ ...opportunityForm, owner_email: e.target.value })} /></Field>}
          <Field label="Notes"><input className={inputClass} maxLength={5000} value={opportunityForm.notes} onChange={(e) => setOpportunityForm({ ...opportunityForm, notes: e.target.value })} /></Field>
          <div className="flex items-end gap-2"><button disabled={saving} className="rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950">{editing ? 'Save opportunity' : 'Add opportunity'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setOpportunityForm(EMPTY_OPPORTUNITY); }} className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm">Cancel</button>}</div>
        </form>
      );
    }
    if (view === 'tasks') {
      return (
        <form onSubmit={(event) => { event.preventDefault(); save('tasks', taskForm); }} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-4">{editing ? 'Edit task' : 'Create task'}</h3>
          <Field label="Title"><input className={inputClass} required maxLength={200} value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} /></Field>
          <Field label="Due date"><input className={inputClass} type="datetime-local" value={datetimeLocalValue(taskForm.due_at)} onChange={(e) => setTaskForm({ ...taskForm, due_at: e.target.value ? new Date(e.target.value).toISOString() : '' })} /></Field>
          <Field label="Priority"><select className={selectClass} value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>{['low', 'normal', 'high'].map((priority) => <option key={priority}>{priority}</option>)}</select></Field>
          {['owner', 'admin'].includes(role) && <Field label="Assign to"><input className={inputClass} type="email" value={taskForm.assigned_to || summary?.admin?.email} onChange={(e) => setTaskForm({ ...taskForm, assigned_to: e.target.value })} /></Field>}
          <Field label="Contact"><select className={selectClass} value={taskForm.contact_id} onChange={(e) => setTaskForm({ ...taskForm, contact_id: e.target.value })}><option value="">No contact</option>{contactOptions}</select></Field>
          <Field label="Opportunity"><select className={selectClass} value={taskForm.opportunity_id} onChange={(e) => setTaskForm({ ...taskForm, opportunity_id: e.target.value })}><option value="">No opportunity</option>{opportunityOptions}</select></Field>
          <Field label="Description"><input className={inputClass} maxLength={5000} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} /></Field>
          <div className="flex items-end gap-2"><button disabled={saving} className="rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950">{editing ? 'Save task' : 'Create task'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setTaskForm(EMPTY_TASK); }} className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm">Cancel</button>}</div>
        </form>
      );
    }
    if (view === 'activities') {
      return (
        <form onSubmit={(event) => { event.preventDefault(); save('activities', activityForm, null); }} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-4">Log an activity</h3>
          <Field label="Type"><select className={selectClass} value={activityForm.activity_type} onChange={(e) => setActivityForm({ ...activityForm, activity_type: e.target.value })}>{['note', 'call', 'email', 'meeting'].map((type) => <option key={type}>{type}</option>)}</select></Field>
          <Field label="Subject"><input className={inputClass} required maxLength={200} value={activityForm.subject} onChange={(e) => setActivityForm({ ...activityForm, subject: e.target.value })} /></Field>
          <Field label="Contact"><select className={selectClass} value={activityForm.contact_id} onChange={(e) => setActivityForm({ ...activityForm, contact_id: e.target.value })}><option value="">No contact</option>{contactOptions}</select></Field>
          <Field label="Opportunity"><select className={selectClass} value={activityForm.opportunity_id} onChange={(e) => setActivityForm({ ...activityForm, opportunity_id: e.target.value })}><option value="">No opportunity</option>{opportunityOptions}</select></Field>
          <Field label="Notes"><input className={inputClass} maxLength={5000} value={activityForm.body} onChange={(e) => setActivityForm({ ...activityForm, body: e.target.value })} /></Field>
          <div className="flex items-end"><button disabled={saving} className="rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950">Save activity</button></div>
        </form>
      );
    }
    return null;
  }

  function renderRows() {
    const canAdminister = ['owner', 'admin'].includes(role);
    const currentEmail = summary?.admin?.email;
    if (view === 'contacts') return (
      <Table headers={['Contact', 'Company', 'Role / source', 'Status', 'Updated', 'Actions']}>
        {items.map((item) => <tr key={item.id}>
          <td className={cellClass}><strong>{item.full_name}</strong><div className="text-slate-400">{item.email}</div><div className="text-slate-500">{item.phone}</div></td>
          <td className={cellClass}>{item.company_name || '—'}</td><td className={cellClass}>{item.job_title || '—'}<div className="text-slate-500">{item.source}</div></td>
          <td className={`${cellClass} capitalize`}>{item.status}</td><td className={`${cellClass} whitespace-nowrap text-slate-400`}>{dateLabel(item.updated_at)}</td>
          <td className={cellClass}><div className="flex gap-2">{role !== 'viewer' && <button onClick={() => { setEditing(item.id); setContactForm({ ...item, company: item.company_name || '' }); }} className="text-gold-300 hover:text-gold-200">Edit</button>}{canAdminister && <button onClick={() => remove('contacts', item.id)} className="text-rose-300 hover:text-rose-200">Archive</button>}</div></td>
        </tr>)}
      </Table>
    );
    if (view === 'companies') return (
      <Table headers={['Company', 'Industry', 'Contacts', 'Open deals', 'Status', 'Actions']}>
        {items.map((item) => <tr key={item.id}>
          <td className={cellClass}><strong>{item.name}</strong><div className="text-slate-400">{item.website}</div></td><td className={cellClass}>{item.industry || '—'}</td>
          <td className={cellClass}>{item.contact_count}</td><td className={cellClass}>{item.open_opportunities}</td><td className={`${cellClass} capitalize`}>{item.status}</td>
          <td className={cellClass}><div className="flex gap-2">{role !== 'viewer' && <button onClick={() => { setEditing(item.id); setCompanyForm({ name: item.name, website: item.website, industry: item.industry, notes: item.notes, status: item.status }); }} className="text-gold-300">Edit</button>}{canAdminister && <button onClick={() => remove('companies', item.id)} className="text-rose-300">Archive</button>}</div></td>
        </tr>)}
      </Table>
    );
    if (view === 'opportunities') return (
      <Table headers={['Opportunity', 'Company / contact', 'Value', 'Stage', 'Probability', 'Close date', 'Owner', 'Actions']}>
        {items.map((item) => <tr key={item.id}>
          <td className={cellClass}><strong>{item.title}</strong><div className="text-slate-500">{item.notes}</div></td>
          <td className={cellClass}>{item.company_name || '—'}<div className="text-slate-400">{item.contact_name}</div></td>
          <td className={cellClass}>{money(item.value_minor, item.currency)}</td>
          <td className={cellClass}><select className={selectClass} value={item.stage} disabled={role === 'viewer'} onChange={(e) => updateOpportunityStage(item, e.target.value)} aria-label={`Stage for ${item.title}`}>{['prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((stage) => <option key={stage}>{stage}</option>)}</select></td>
          <td className={cellClass}>{item.probability}%</td><td className={cellClass}>{item.expected_close_date || '—'}</td><td className={cellClass}>{item.owner_email || '—'}</td>
          <td className={cellClass}><div className="flex gap-2">{role !== 'viewer' && (canAdminister || item.owner_email === currentEmail) && <button onClick={() => { setEditing(item.id); setOpportunityForm({ ...item, company: item.company_name || '', value: String(item.value_minor / 100), contact_id: item.contact_id || '' }); }} className="text-gold-300">Edit</button>}{canAdminister && <button onClick={() => remove('opportunities', item.id)} className="text-rose-300">Close lost</button>}</div></td>
        </tr>)}
      </Table>
    );
    if (view === 'tasks') return (
      <Table headers={['Task', 'Due', 'Priority', 'Assigned to', 'Related record', 'Status', 'Actions']}>
        {items.map((item) => <tr key={item.id}>
          <td className={cellClass}><strong>{item.title}</strong><div className="text-slate-400">{item.description}</div></td><td className={cellClass}>{item.due_at ? dateLabel(item.due_at) : '—'}</td>
          <td className={`${cellClass} capitalize`}>{item.priority}</td><td className={cellClass}>{item.assigned_to}</td><td className={cellClass}>{item.contact_name || item.opportunity_title || '—'}</td>
          <td className={cellClass}><select className={selectClass} value={item.status} disabled={role === 'viewer'} onChange={(e) => updateTaskStatus(item, e.target.value)} aria-label={`Status for task ${item.title}`}>{['open', 'in_progress', 'done', 'cancelled'].map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}</select></td>
          <td className={cellClass}><div className="flex gap-2">{role !== 'viewer' && (canAdminister || item.assigned_to === currentEmail) && <button onClick={() => { setEditing(item.id); setTaskForm({ ...item, due_at: item.due_at || '' }); }} className="text-gold-300">Edit</button>}{canAdminister && <button onClick={() => remove('tasks', item.id)} className="text-rose-300">Cancel</button>}</div></td>
        </tr>)}
      </Table>
    );
    if (view === 'activities') return (
      <Table headers={['Activity', 'Subject / notes', 'Contact', 'Opportunity', 'By', 'When']}>
        {items.map((item) => <tr key={item.id}><td className={`${cellClass} capitalize`}>{item.activity_type}</td><td className={cellClass}><strong>{item.subject}</strong><div className="text-slate-400">{item.body}</div></td><td className={cellClass}>{item.contact_name || '—'}</td><td className={cellClass}>{item.opportunity_title || '—'}</td><td className={cellClass}>{item.actor_email}</td><td className={cellClass}>{dateLabel(item.created_at)}</td></tr>)}
      </Table>
    );
    if (view === 'leads') return (
      <Table headers={['Contact', 'Company', 'Request', 'Received', 'Status']}>
        {items.map((item) => <tr key={item.id}><td className={cellClass}><strong>{item.full_name}</strong><div><a className="text-gold-300" href={`mailto:${item.work_email}`}>{item.work_email}</a></div><div className="text-slate-400">{item.phone_number}</div></td><td className={cellClass}>{item.company_name}</td><td className={cellClass}>{item.service_required}<div className="text-slate-400">{item.industry}</div><div className="max-w-sm whitespace-pre-wrap text-slate-500">{item.notes}</div></td><td className={cellClass}>{dateLabel(item.created_at)}</td><td className={cellClass}><select className={selectClass} value={item.status} disabled={role === 'viewer'} onChange={(e) => updateLeadStatus(item, e.target.value)} aria-label={`Status for ${item.full_name}`}>{['new', 'contacted', 'scheduled', 'closed'].map((status) => <option key={status}>{status}</option>)}</select></td></tr>)}
      </Table>
    );
    if (view === 'newsletter') return (
      <Table headers={['Email', 'Subscribed', 'Active']}>
        {items.map((item) => <tr key={item.email}><td className={cellClass}>{item.email}</td><td className={cellClass}>{dateLabel(item.subscribed_at)}</td><td className={cellClass}>{item.is_active ? 'Yes' : 'No'}</td></tr>)}
      </Table>
    );
    if (view === 'team') return (
      <>
        <form onSubmit={createTeamMember} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-4">
          <h3 className="text-sm font-semibold sm:col-span-4">Invite team access (Cloudflare Access must also allow this email)</h3>
          <Field label="Email"><input required type="email" className={inputClass} value={teamForm.email} onChange={(e) => setTeamForm({ ...teamForm, email: e.target.value })} /></Field>
          <Field label="Name"><input maxLength={200} className={inputClass} value={teamForm.display_name} onChange={(e) => setTeamForm({ ...teamForm, display_name: e.target.value })} /></Field>
          <Field label="Role"><select className={selectClass} value={teamForm.role} onChange={(e) => setTeamForm({ ...teamForm, role: e.target.value })}>{['admin', 'agent', 'viewer'].map((roleName) => <option key={roleName}>{roleName}</option>)}</select></Field>
          <button disabled={saving} className="self-end rounded-lg bg-gold-500 px-4 py-2.5 text-sm font-semibold text-slate-950">Add member</button>
        </form>
        <Table headers={['Email', 'Name', 'Role', 'Active', 'Actions']}>
          {items.map((item) => <TeamTableRow key={item.email} item={item} update={updateTeamMember} />)}
        </Table>
      </>
    );
    if (view === 'audit') return (
      <Table headers={['When', 'Actor', 'Action', 'Record', 'ID', 'Details']}>
        {items.map((item) => <tr key={item.id}><td className={cellClass}>{dateLabel(item.created_at)}</td><td className={cellClass}>{item.actor_email}</td><td className={cellClass}>{item.action}</td><td className={cellClass}>{item.entity_type}</td><td className={cellClass}>{item.entity_id}</td><td className={cellClass}><code className="text-xs text-slate-400">{item.metadata}</code></td></tr>)}
      </Table>
    );
    return null;
  }

  function renderOverview() {
    if (!summary) return <p className="text-slate-400">Loading CRM overview…</p>;
    const metrics = [
      ['Contacts', summary.contacts, ContactRound],
      ['Companies', summary.companies, Building2],
      ['Open pipeline', money(summary.pipelineValueMinor), CircleDollarSign],
      ['Open tasks', summary.openTasks, ClipboardList],
      ['Overdue tasks', summary.overdueTasks, Activity],
      ['Website enquiries', summary.consultationLeads, Users],
    ];
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {metrics.map(([label, value, Icon]) => <article key={label} className="rounded-xl border border-slate-800 bg-slate-900/65 p-5"><div className="flex items-center justify-between text-sm text-slate-400"><span>{label}</span><Icon className="h-4 w-4 text-gold-400" /></div><div className="mt-3 text-2xl font-semibold text-white">{value}</div></article>)}
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="rounded-xl border border-slate-800 bg-slate-900/65 p-5">
            <h2 className="mb-4 text-lg font-semibold">Sales pipeline</h2>
            <div className="space-y-3">
              {['prospecting', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((stage) => {
                const item = summary.pipeline.find((row) => row.stage === stage);
                return <div key={stage} className="flex items-center justify-between gap-4 border-b border-slate-800 pb-2 text-sm"><span className="capitalize text-slate-400">{stage}</span><span>{item?.total || 0} <span className="ml-2 text-slate-500">{money(item?.value_minor)}</span></span></div>;
              })}
            </div>
          </section>
          <section className="rounded-xl border border-slate-800 bg-slate-900/65 p-5">
            <h2 className="mb-4 text-lg font-semibold">Recent activity</h2>
            {summary.recentActivities.length ? <ul className="space-y-3">{summary.recentActivities.map((item) => <li className="border-b border-slate-800 pb-3" key={item.id}><p className="text-sm font-medium">{item.subject}</p><p className="mt-1 text-xs text-slate-400">{item.activity_type} · {item.contact_name || item.opportunity_title || 'CRM'} · {item.actor_email}</p><p className="mt-1 text-xs text-slate-500">{dateLabel(item.created_at)}</p></li>)}</ul> : <p className="text-sm text-slate-500">Activity you log will appear here.</p>}
          </section>
        </div>
        <p className="flex items-start gap-2 rounded-xl border border-emerald-900 bg-emerald-950/30 p-4 text-xs text-emerald-200"><ShieldCheck className="h-4 w-4 shrink-0" />Protected by signed Cloudflare Access identity, per-role authorization, same-origin mutation checks, private no-store responses, append-only audit events, and per-admin API rate limits.</p>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/95">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-7">
          <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-400">Softagenz · Secure Workspace</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">CRM Dashboard</h1></div>
          <div className="flex items-center gap-3"><span className="hidden text-right text-xs text-slate-400 sm:block">{summary?.admin?.email}<span className="block capitalize text-gold-300">{role || 'Checking role…'}</span></span><a href="/cdn-cgi/access/logout" className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-gold-500"><LogOut className="h-4 w-4" />Sign out</a><a href="/" className="text-xs text-slate-400 hover:text-white">Website</a></div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1500px] gap-5 px-4 py-6 sm:px-7 lg:grid-cols-[210px_minmax(0,1fr)]">
        <nav aria-label="CRM sections" className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible">
          {visibleViews.map(([id, label, Icon]) => <button key={id} onClick={() => chooseView(id)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition ${view === id ? 'bg-gold-500/15 text-gold-300 ring-1 ring-gold-500/30' : 'text-slate-400 hover:bg-slate-900 hover:text-white'}`}><Icon className="h-4 w-4" />{label}</button>)}
        </nav>
        <section className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-semibold capitalize">{view === 'overview' ? 'Workspace overview' : view === 'opportunities' ? 'Sales pipeline' : view.replace('_', ' ')}</h2><p className="mt-1 text-xs text-slate-500">{view === 'overview' ? 'Current CRM performance and recent work.' : `${total} records · role-based access`}</p></div>
            {view !== 'overview' && view !== 'reports' && view !== 'audit' && view !== 'team' && <div className="flex gap-2">{view === 'contacts' && <>{['owner', 'admin'].includes(role) && <><a href="/api/admin/crm?resource=export_contacts" className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs hover:border-gold-500"><Download className="h-4 w-4" />Export CSV</a><label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs hover:border-gold-500"><FileUp className="h-4 w-4" />Import CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={importCsv} /></label></>}</>}{view === 'opportunities' && ['owner', 'admin'].includes(role) && <a href="/api/admin/crm?resource=export_opportunities" className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs hover:border-gold-500"><Download className="h-4 w-4" />Export CSV</a>}</div>}
          </div>
          {error && <div role="alert" className="flex items-start justify-between gap-4 rounded-lg border border-red-900 bg-red-950/50 p-3 text-sm text-red-200"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X className="h-4 w-4" /></button></div>}
          {notice && <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-900 bg-emerald-950/40 p-3 text-sm text-emerald-200"><Check className="h-4 w-4" />{notice}</p>}
          {['overview', 'reports'].includes(view) ? renderOverview() : (
            <div className="space-y-4">
              {role !== 'viewer' && renderForm()}
              {view !== 'team' && view !== 'audit' && renderSearchAndFilters()}
              {loading ? <p className="flex items-center gap-2 py-12 text-sm text-slate-400"><LoaderCircle className="h-4 w-4 animate-spin" />Loading records…</p> : renderRows()}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span>Showing {total ? (page - 1) * limit + 1 : 0}–{Math.min(page * limit, total)} of {total}</span>
                <div className="flex items-center gap-2"><select value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }} className={`${selectClass} py-1.5`} aria-label="Rows per page">{[25, 50, 100].map((size) => <option key={size} value={size}>{size} per page</option>)}</select><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded border border-slate-700 p-1.5 disabled:opacity-40" aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button><span>{page} / {Math.max(1, Math.ceil(total / limit))}</span><button disabled={page >= Math.ceil(total / limit)} onClick={() => setPage((value) => value + 1)} className="rounded border border-slate-700 p-1.5 disabled:opacity-40" aria-label="Next page"><ChevronRight className="h-4 w-4" /></button></div>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function TeamTableRow({ item, update }) {
  const [draft, setDraft] = useState(item);
  useEffect(() => setDraft(item), [item]);
  return (
    <tr>
      <td className={cellClass}>{item.email}</td>
      <td className={cellClass}><input className={`${inputClass} w-40`} value={draft.display_name || ''} onChange={(e) => setDraft({ ...draft, display_name: e.target.value })} disabled={item.role === 'owner'} aria-label={`Display name for ${item.email}`} /></td>
      <td className={cellClass}>{item.role === 'owner' ? 'Owner' : <select className={selectClass} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} aria-label={`Role for ${item.email}`}>{['admin', 'agent', 'viewer'].map((role) => <option key={role}>{role}</option>)}</select>}</td>
      <td className={cellClass}>{item.role === 'owner' ? 'Always active' : <input type="checkbox" checked={Boolean(draft.is_active)} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked ? 1 : 0 })} aria-label={`Active status for ${item.email}`} />}</td>
      <td className={cellClass}>{item.role !== 'owner' && <button onClick={() => update(draft)} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-gold-300 hover:border-gold-500">Save</button>}</td>
    </tr>
  );
}
