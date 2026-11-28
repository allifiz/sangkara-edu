# Sangkara Edu

Multi-tenant school management foundation by Sangkara Karya. React, Express, Drizzle and Turso/libSQL; email/password authentication without Firebase.

## Local development

Requires Node 22+, npm. Copy .env.example to .env, supply the three SUPERADMIN variables (password at least 16 characters), then:

    npm install
    npm run db:push
    npm run db:seed
    npm run server
    # second terminal
    npm run dev

Open http://localhost:5173. First login requires password change. Remove SUPERADMIN_INITIAL_PASSWORD after seeding. The flagship demo school is created without a default school admin; use superadmin impersonation for access.

## Turso

Create a dedicated database (not LeadFlow):

    turso db create sangkara-edu
    turso db show sangkara-edu --url
    turso db tokens create sangkara-edu

Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in server environment only. Use db:push only for a fresh dev database; generate/review migrations and use db:migrate for production. Set APP_ORIGIN to exact HTTPS origin. For a single Node service, build with npm run build and start with NODE_ENV=production npm start.

## Scope

This repository initially contained only a README. The 20 existing modules are not available here; this is a new foundation, not a migration. It implements platform and school login, server sessions, school provisioning, plan/status/quota settings, credential resets, impersonation, public school identity, and student creation/list. The other module states are empty placeholders, not implemented academic workflows. No actual student records should be entered yet.

Before production: source import and per-module migration, MFA for superadmins, shared rate limiting for multi-instance deployments, security and concurrency integration tests, session cleanup, backup/restore, real school admin provisioning for flagship, audit viewer, public PPDB/CMS and remaining UI, privacy review. No cloud database has been provisioned by this commit. Do not deploy as production until these gates pass.

See official Drizzle Turso docs: https://orm.drizzle.team/docs/sqlite/connect-turso
