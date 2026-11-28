CREATE TABLE user_mfa (user_id text PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE, encrypted_secret text NOT NULL, enabled integer NOT NULL DEFAULT 0, last_step integer NOT NULL DEFAULT -1, pending_until integer NOT NULL, recovery_hashes text NOT NULL, created_at integer NOT NULL);
--> statement-breakpoint
CREATE TABLE auth_throttle (key text PRIMARY KEY NOT NULL, attempts integer NOT NULL, window_start integer NOT NULL);
--> statement-breakpoint
CREATE INDEX auth_throttle_window_idx ON auth_throttle(window_start);
