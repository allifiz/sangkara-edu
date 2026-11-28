# Sangkara Edu integrated suite

Reference: allifiz/sangkara-education @ 1d46d803fabd7a2fc9b0a9920a858133791a7c80. The original 20-module administrative UI and demo data are imported; Express, Turso, Drizzle and server-managed cookie sessions replace Firebase/PostgreSQL.

## Run locally
Use Node 22, npm install, set local file database and APP_ORIGIN in .env, run npm run db:push for fresh local development, npm run db:seed once, npm run server and npm run dev. Never put real credentials in source control. npm test runs synthetic integration and migration checks.

## Features
Superadmin console: overview, search/filter, school details, package/quota/status, credential issue/reset, impersonation, server audit log. Permanent tenant deletion intentionally disabled.
School workspace: namespaced per-module state with optimistic versions; student directory reconciled transactionally with relational students table. Existing records retained. Admin UI includes reference modules; role-switching and destructive reset disabled.
Public portal: tenant branding, CMS articles/comments, teacher names/subjects, facilities, agenda, PPDB with server-generated registration ID. No public access to private applicants or learner records. Demo pages explicitly labeled; don't enter real pupil data.
Role accounts: teacher/student/parent/staff linked to a concrete person in their school. Teacher attendance and subject grade updates limited to assigned classes. Student assignments via HTTPS links, timed server-scored CBT, letter requests; parent sees linked child and can request a letter. Staff portal is limited to announcements. Remaining role workflows need acceptance testing and extensions; no client-controlled role switch.
Billing: reference plan defaults 350k/750k/1.5m IDR, manual subscription cycle/renewal/trial dates, manual invoice and verified payment ledger. No gateway, automatic charging or automatic suspension.
Routing: query URLs work now. For a verified wildcard domain, configure TENANT_BASE_DOMAIN, attach the domain to Vercel and complete provider DNS/TLS verification first. Set APP_ORIGIN to the official root origin if needed. Runtime host resolution and same-host origin validation support registered tenant slugs. Host-only cookies are intentionally not shared between tenant hosts.
Security: hashed passwords, server-side revocable sessions, strict origin checks, versioned state, database-backed login rate limits, encrypted TOTP, one-time recovery codes and audit events. MFA requires a protected 32-byte encryption key and user enrollment. Set SUPERADMIN_REQUIRE_MFA=true only after the owner has enrolled and legacy deployments are retired.

## Deploy
The foundation migration is already applied. The new 0001_security migration adds user_mfa and auth_throttle without deleting tables or records. For the exact approved staging DB use a one-time preview build with npm run build && npm run db:bootstrap; restore npm run build afterward. Do not rerun db:seed. Keep encryption keys and password recovery material in a protected backup; rotate the encryption key only through a controlled migration.

## Production gates
Staging is for synthetic data only. Before a commercial release: normalize high-risk academic/financial records beyond transitional per-module JSON; validate every academic workflow, role permissions, grades and CBT concurrency under load; enforce MFA and retire old deployments sharing the same DB; configure separate staging/production databases; complete backup/restore drill, retention/deletion policy and privacy review; set verified DNS/TLS; integrate a payment gateway if desired. No real student data until these gates pass.
