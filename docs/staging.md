# Staging setup

Use a dedicated Turso database, never LeadFlow. The local integration test uses an isolated temporary libSQL file and synthetic identities; it never connects to a real database.

1. Create a database in https://app.turso.tech/ or run turso db create sangkara-edu-staging.
2. Retrieve the database URL and scoped database auth token. Store in local .env or the deployment provider's encrypted environment variables, never Git or chat.
3. Set APP_ORIGIN to the exact browser origin, and SUPERADMIN_NAME, SUPERADMIN_EMAIL, SUPERADMIN_INITIAL_PASSWORD (16+ characters).
4. On an empty staging database run npm install, npm run db:generate, review generated SQL, npm run db:migrate, npm run db:seed. Remove initial password after seeding.
5. Run npm run build and npm start. Verify /api/health and login, change initial password, provision two test schools, then verify isolation and reset. Set NODE_ENV=production and HTTPS for a hosted staging deployment.
6. Production is blocked until source migration, MFA, concurrency/security testing, privacy review, backup restoration and original module implementation.

CI runs build and integration tests with local libSQL. It requires no cloud credentials. Do not confuse a local CI pass with a real Turso connectivity test.
