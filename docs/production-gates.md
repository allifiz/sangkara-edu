# Production checklist

- Import the original 20 modules and inventory each data model. No migration can be validated until the source is available.
- Normalize attendance, teachers, payments, admissions, exams, grades, articles and comments; use per-module optimistic version checks only for non-critical configuration.
- Add MFA for privileged users, distributed login throttling, revocation/concurrency tests, session expiration cleanup, security logging, and backup restoration tests.
- Test two tenants against every endpoint, including forged identifiers, suspended tenants, quota races, credential resets, and impersonation.
- Use an explicit reviewed migration in a separate staging database first. Never reuse a LeadFlow database or token.
- No real pupil data before privacy and security review.
