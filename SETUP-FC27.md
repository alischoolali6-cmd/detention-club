# FC 27 PlayStation booking: setup (about 20 minutes)

The booking page (`book.html`) and admin (`fc-admin.html`) are already on the site but **hidden** until `bookingEnabled: true` in `config.js`.

1. **New Supabase project** (the old one no longer exists). Copy the *Project URL* and the *anon public key* (Settings → API).
2. **Database**: SQL Editor → paste all of `supabase-fc27.sql` → Run.
3. **Admin login**: Authentication → Users → Add user → email `ali@detentionclub.app`, your own strong password, tick Auto-confirm. Turn OFF "Allow new users to sign up" (Authentication → Sign In / Providers).
4. **Payment checker**: Edge Functions → create function `verify-payment`, paste `supabase/functions/verify-payment/index.ts`, deploy. Then Edge Functions → Secrets → add `ANTHROPIC_API_KEY` (your key from console.anthropic.com). Never put this key in the website files. Set a monthly spend limit in the Anthropic console.
   Optional secrets: `FC_MODEL` (cheaper: `claude-haiku-4-5-20251001`), `FC_MAX_AI_PER_HOUR`.
5. **Settings**: open `fc-admin.html`, log in, Settings tab: enter the IBAN and account name that receive Benefit payments, check date and times, Save.
6. **Test the checker**: Settings → "Test the payment checker" with a real screenshot of a 500 fils Benefit payment.
7. Give Claude the Project URL + anon key. It sets `supabaseUrl`, `supabaseAnonKey`, `bookingEnabled: true` and pushes.

Notes: the AI check lowers fake screenshots but cannot guarantee them. Check "Paid" bookings against your bank app at the stall; admin can cancel, mark no-show or mark paid.
