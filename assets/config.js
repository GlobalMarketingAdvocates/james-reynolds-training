// Your Friend James Reynolds — Training (Adyton Sacrarium) public config.
//
// Load order: this file BEFORE any script that creates the Supabase client.
//
// Wired Dec 13, 2026 (redeploy after Pages deploy timeout) to the
// dedicated training Supabase project
// (james-reynolds-training, James's new account). Accounts, lead capture,
// progress, and worksheets sync there. If these values are ever emptied,
// the site falls back to LOCAL MODE: trainings readable, progress and
// worksheets kept in the browser only, nothing hard-fails.
//
// The publishable key is PUBLIC by design — it is safe in this file and
// in the public repo because Row Level Security decides what each user
// can read/write (see supabase/migrations/0001_training_init.sql).
// NEVER put the service_role/secret key here: it bypasses RLS.
window.TRAINING_CONFIG = {
  supabaseUrl: "https://ywmwupvmnuvnhcnkcbam.supabase.co",
  supabaseAnonKey: "sb_publishable_tn1c8Il-xs9aXyAS0s26Nw_mIDbHkVm"
};
