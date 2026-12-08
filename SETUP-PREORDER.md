# Pre-orders: setup
1. Supabase -> SQL Editor -> paste all of `supabase-preorder.sql` -> Run. (Creates the pre-order tables, the 13 items with prices, copies your IBAN, and turns off FC 27.)
2. Supabase -> Edge Functions -> `verify-payments` -> Code -> replace everything with `supabase/functions/verify-payment/index.ts` -> Deploy. (Same secrets as before: ANTHROPIC_API_KEY, FC_MODEL.)
3. Admin: /po-admin.html (same login). Settings tab: check the IBAN; Payments tab shows every screenshot; "Test the payment checker" to try a real screenshot.
