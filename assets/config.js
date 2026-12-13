// Your Friend James Reynolds — Training (Adyton Sacrarium) public config.
//
// Load order: this file BEFORE any script that creates the Supabase client.
//
// Empty values = LOCAL MODE: the site runs
// fully static — trainings readable, progress/worksheets kept in the
// browser only, download gate falls back to whatever the frontend does
// without a backend. Nothing hard-fails because the backend is absent.
//
// After the Supabase project is provisioned (see supabase/README.md),
// fill in the two values from Dashboard -> Settings -> API:
//   supabaseUrl:     "https://<project-ref>.supabase.co"
//   supabaseAnonKey: the anon / publishable key
//
// The anon key is PUBLIC by design — it is safe in this file and in the
// public repo because Row Level Security decides what each user can
// read/write (see supabase/migrations/0001_training_init.sql).
// NEVER put the service_role key (or any secret) here: it bypasses RLS.
window.TRAINING_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
