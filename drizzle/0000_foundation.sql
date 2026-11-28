CREATE TABLE schools (id text PRIMARY KEY NOT NULL, slug text NOT NULL UNIQUE, name text NOT NULL, level text NOT NULL, address text NOT NULL, email text NOT NULL, accent text NOT NULL, plan text NOT NULL CHECK(plan IN ('Starter','Pro','Enterprise')), student_quota integer NOT NULL CHECK(student_quota>0), status text NOT NULL CHECK(status IN ('ACTIVE','TRIAL','SUSPENDED')), created_at integer NOT NULL);
--> statement-breakpoint
CREATE TABLE users (id text PRIMARY KEY NOT NULL, school_id text REFERENCES schools(id), full_name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL, is_active integer NOT NULL DEFAULT 1, must_change_password integer NOT NULL DEFAULT 1, last_login_at integer, created_at integer NOT NULL, CHECK ((role='SUPERADMIN' AND school_id IS NULL) OR (role IN ('SCHOOL_ADMIN','TEACHER','STUDENT','PARENT','STAFF') AND school_id IS NOT NULL)));
--> statement-breakpoint
CREATE INDEX users_school_idx ON users(school_id);
--> statement-breakpoint
CREATE TABLE sessions (token_hash text PRIMARY KEY NOT NULL, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, impersonated_school_id text REFERENCES schools(id), expires_at integer NOT NULL, created_at integer NOT NULL);
--> statement-breakpoint
CREATE INDEX sessions_user_idx ON sessions(user_id);
--> statement-breakpoint
CREATE TABLE students (id text PRIMARY KEY NOT NULL, school_id text NOT NULL REFERENCES schools(id), student_number text NOT NULL, name text NOT NULL, class_name text NOT NULL, created_at integer NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX student_number_tenant ON students(school_id,student_number);
--> statement-breakpoint
CREATE TABLE school_module_states (school_id text NOT NULL REFERENCES schools(id), module_key text NOT NULL, state_json text NOT NULL, version integer NOT NULL DEFAULT 1, updated_at integer NOT NULL, PRIMARY KEY(school_id,module_key));
--> statement-breakpoint
CREATE TABLE platform_audit_logs (id text PRIMARY KEY NOT NULL, actor_id text NOT NULL REFERENCES users(id), school_id text REFERENCES schools(id), action text NOT NULL, created_at integer NOT NULL);
