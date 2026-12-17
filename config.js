// Public Supabase values (the anon key is safe to publish; security comes from the database rules in supabase-setup.sql).
window.DC_CONFIG = {
  // The online store (index, checkout, track, admin) runs on the po_* tables in supabase-store.sql.
  mode: "store",
  // true = show the Pre-order page (Quest School teachers and students, Benefit only). See SETUP-PREORDER.md.
  preorderEnabled: true,
  supabaseUrl: "https://ghxdhdmtaeeymzdcdinu.supabase.co",
  supabaseAnonKey: "sb_publishable_N4JnMSJUhGT9fOwo5GJdmA_om3Hq_Su"
};
