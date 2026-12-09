# Deploying to Cloudflare Workers

The Next.js app runs on Cloudflare Workers using OpenNext, with consultation
leads and newsletter subscribers stored in Cloudflare D1.

## Deploy

1. Install dependencies with `npm install`.
2. Log in with `npx wrangler login`.
3. Configure the Worker variables and secrets below.
4. Apply the D1 schema with `npx wrangler d1 migrations apply yovarin-db --remote`.
5. Test using `npm run cf:preview`.
6. Deploy with `npm run cf:deploy`; the production URL is
   `https://yovarin.yovarin.workers.dev/`.

The `yovarin-db` database is already provisioned for this project. Migrations
create the consultation-lead, newsletter-subscriber, account-authentication,
and CRM tables. Do not apply a destructive migration.

### Automatic deployment from GitHub

`.github/workflows/deploy-cloudflare.yml` builds and deploys the Worker after
each push to `main`, applying pending D1 migrations first. Configure these
GitHub repository Actions secrets and variable:

- `CLOUDFLARE_API_TOKEN`: token with Workers Scripts Edit and D1 Edit access.
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID.
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Actions variable): the public key for the
  Turnstile widget allowed on the production hostname.

The Worker must also have the runtime secrets `AUTH_SECRET`,
`TURNSTILE_SECRET_KEY`, and `RESEND_API_KEY`, plus the `EMAIL_FROM` variable.
Set those in Cloudflare before relying on account registration and recovery.

## Softagenz Pilot AI

The Pilot endpoint uses an OpenAI-compatible chat-completions API and a
permission-limited ERPNext/Frappe API account. Configure these Worker variables
and secrets before enabling live queries:

- `PILOT_AI_BASE_URL`: HTTPS base URL for the provider API, such as
  `https://provider.example/v1`.
- `PILOT_AI_MODEL`: model name supported by that endpoint.
- `PILOT_AI_API_KEY`: provider API key (Worker secret).
- `FRAPPE_BASE_URL`: HTTPS URL of the ERPNext site.
- `FRAPPE_API_KEY` and `FRAPPE_API_SECRET`: credentials for a dedicated
  read-only ERPNext user (both Worker secrets).
- `PILOT_ALLOWED_EMAILS`: comma-separated email addresses of verified Softagenz
  accounts permitted to query this shared ERP connection.

Grant that ERPNext user read-only access only to the required `Sales Invoice`,
`Bin`, `Item`, and `Work Order` records and fields. Pilot enforces its own
doctype/field allowlist, limits queries to 20 records, and uses Frappe's
permission-checked `frappe.client.get_list` API; the ERPNext account's
permissions remain essential. The question and returned ERP records are sent
to the configured AI provider. Confirm your organization's data-processing
requirements with that provider before adding credentials. The Pilot also
requires the existing `API_LIMITER`, `TURNSTILE_SECRET_KEY`, and
`NEXT_PUBLIC_TURNSTILE_SITE_KEY` settings. Requests require a signed-in,
verified Softagenz account whose email is on `PILOT_ALLOWED_EMAILS`; this
allowlist is required because the configured Frappe API identity is shared
across requests and does not inherit each visitor's ERPNext identity.

Set the `PILOT_AI_API_KEY`, `FRAPPE_API_KEY`, and `FRAPPE_API_SECRET` using
`npx wrangler secret put`; set the base URLs, model name, and approved email
list as Worker variables. For local development, set them in `.dev.vars`.
Never commit real credentials. Pilot returns a configuration error until all
required settings are present. The rest of the site's currently rendered
sections do not require a separate feature-activation flag.

## Form protection

Create a Cloudflare Turnstile widget that permits `softagenz.softagenz.workers.dev`.
Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the build environment and
`TURNSTILE_SECRET_KEY` as a Worker secret. Public form submissions are rate
limited using the `API_LIMITER` binding and rejected if Turnstile is missing or
invalid; the forms remain unavailable until both keys are configured.

For local development, copy `.dev.vars.example` to `.dev.vars` and provide the
secret values. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` must also be set in the build
environment.

## Private CRM admin dashboard

The CRM is available at `/admin`. Create a Cloudflare Access self-hosted
application covering `/admin*` and `/api/admin/*`, require MFA in its Access
policy, and allow only approved staff. Configure these Worker variables:

- `ADMIN_EMAIL`: the exact email for the immutable owner account.
- `CF_ACCESS_TEAM_DOMAIN`: the Access team hostname, such as
  `your-team.cloudflareaccess.com`.
- `CF_ACCESS_AUD`: the Access application's audience tag.

The configured `ADMIN_EMAIL` has the Owner role. Only the owner can add or
change CRM team roles in the dashboard. Other staff must first be allowed by
Cloudflare Access, then be added on the CRM Team page as Admin, Agent, or
Viewer. Changing a CRM role does not change the separate Cloudflare Access
policy.

Admin API routes independently verify the Cloudflare Access JWT signature,
issuer, audience, expiration, and email before querying D1. Mutations require
same-origin browser requests. CRM responses are not cached; changes are
recorded in an append-only audit log; D1 writes use parameterized queries; CSV
imports are limited to 100 contacts; exports neutralize spreadsheet formula
prefixes. The separate `ADMIN_API_LIMITER` binding limits each admin to 120
read and 120 write requests per minute. Apply migration `0003_crm.sql` and
deploy the `ADMIN_API_LIMITER` binding from `wrangler.jsonc` before using CRM.

The CRM includes contacts, companies, an opportunity pipeline, tasks, activity
notes, consultation leads, newsletter subscribers, reports, CSV import/export,
role management, and audit history. Archive/close actions preserve records
rather than physically deleting them.

Cloudflare Access public-hostname applications require an active domain zone.
The `workers.dev` hostname cannot be protected by a public-hostname Access app.
Use an owned domain configured in Cloudflare and ensure the Access application
covers both dashboard and API paths before granting staff access.
`keep_vars` is enabled in `wrangler.jsonc` so deployments preserve runtime
variables configured in the Cloudflare dashboard.

## Email

Cloudflare Workers do not support outbound SMTP connections. For Cloudflare,
configure a Resend API key as the Worker secret `RESEND_API_KEY` and set
`EMAIL_FROM` to a sender address verified with Resend. The Gmail/Nodemailer settings remain available for local Node.js deployments.

Account registration and password recovery send a six-digit email code that
expires after 10 minutes. Set a unique random `AUTH_SECRET` Worker secret to
protect the stored one-time-code verifiers; it must be at least 32 characters.
Account access also requires the
Turnstile site and secret keys described above. Passwords are stored as PBKDF2
hashes; browser sessions use HttpOnly, SameSite cookies. Resetting a password
invalidates existing sessions.

```powershell
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put AUTH_SECRET
npx wrangler d1 migrations apply yovarin-db --remote
npm run cf:deploy
```

Set `EMAIL_FROM`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `ADMIN_EMAIL`,
`CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD` as Worker/build variables in the
Cloudflare dashboard. For local development, set `AUTH_SECRET`,
`TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and `EMAIL_FROM` in `.dev.vars`, and
set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the build environment.

## Production URL

The site uses `https://yovarin.yovarin.workers.dev/` as its production URL.
`workers_dev` is enabled in `wrangler.jsonc`. Vercel deployments are not managed
by this repository and must be disabled separately in the Vercel dashboard.

## Builds

In Cloudflare Workers Builds, use `npm run cf:build` as the build command and
`npx wrangler deploy` as the deploy command. Add
`NEXT_PUBLIC_TURNSTILE_SITE_KEY` to the build environment. Set the Worker
variables and secrets in the Cloudflare dashboard as described above.

To use the Next.js image optimization API, enable Cloudflare Images for the
account. Image transformations may incur Cloudflare Images charges.
