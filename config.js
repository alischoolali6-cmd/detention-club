// Public Supabase values (the anon key is safe to publish; security comes from the database rules in supabase-setup.sql).
window.DC_CONFIG = {
  // "event" = Bahrain National Day event page (no online ordering). Change to "store" to bring the online store back.
  mode: "event",
  // true = show the FC 27 PlayStation booking page (needs a live Supabase project, see SETUP-FC27.md).
  bookingEnabled: true,
  supabaseUrl: "https://ghxdhdmtaeeymzdcdinu.supabase.co",
  supabaseAnonKey: "sb_publishable_N4JnMSJUhGT9fOwo5GJdmA_om3Hq_Su"
};
