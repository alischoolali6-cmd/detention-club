// Public Supabase values (the anon key is safe to publish; security comes from the database rules in supabase-setup.sql).
window.DC_CONFIG = {
  // "event" = Bahrain National Day event page (no online ordering). Change to "store" to bring the online store back.
  mode: "event",
  // true = show the FC 27 PlayStation booking page (needs a live Supabase project, see SETUP-FC27.md).
  bookingEnabled: false,
  supabaseUrl: "https://eabytshsxqqtnepfgdml.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVhYnl0c2hzeHFxdG5lcGZnZG1sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3Njk4NjQsImV4cCI6MjEwODM0NTg2NH0.JqAyssa0JdXYr3nTnHtezIIQ6Jlxn9RIT_EGGkMfN2g"
};
