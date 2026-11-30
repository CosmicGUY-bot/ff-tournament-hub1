# FF Tournament Hub — setup guide

This is a free-tier starter project for a Free Fire tournament. It includes:
- Public team registration with team logo and 4 main players + 1 substitute photo uploads
- bKash Send Money instructions and TrxID collection
- Admin login, registration/payment review, approve/reject
- Match result entry with per-player kill allocation
- Overall team points, team stats, map-wise stats and MVP leaderboard
- GitHub Pages hosting

## Important before publishing
This is a starter app, not a payment gateway. bKash payments are **manual**: the captain sends money to your displayed number, submits the sender number and TrxID, and an admin verifies it in the bKash account before approving. Never approve based only on a screenshot or a form submission.

The public registration form accepts image uploads. For a public tournament, consider adding CAPTCHA/rate-limiting and stricter upload moderation before sharing widely. Do not store sensitive identity documents.

## 1) Create Supabase project
1. Create a project at https://supabase.com (Free plan).
2. In Project Settings → API, copy the Project URL and anon/public key.
3. Open `config.js` and replace the two placeholder values:
   - `YOUR_SUPABASE_PROJECT_URL`
   - `YOUR_SUPABASE_ANON_PUBLIC_KEY`
   The anon key is intended for browser use. **Never paste a service_role key into frontend code.**
4. In Supabase → SQL Editor, run all of `supabase_schema.sql`.

## 2) Create your admin account
1. In Supabase → Authentication → Users, add an admin user with an email and password (or enable email/password sign-up and create one).
2. Copy that user's UUID.
3. In SQL Editor run (replace the UUID):
   ```sql
   insert into public.admin_users(user_id)
   values ('YOUR-AUTH-USER-UUID');
   ```
4. Only this user can access the admin dashboard. Do not share the admin password.

## 3) Set entry fee and bKash number
1. Open the website and click Admin.
2. Sign in using your admin account.
3. Open Settings.
4. Enter the entry fee, your bKash number, and payment instructions, then save.
5. The public form displays these details automatically.

Suggested instruction text:
`Send Money (not Cash Out) to this bKash number. Enter the sender number and TrxID in the registration form. Registration is confirmed only after admin verification.`

## 4) Publish free with GitHub Pages
1. Create a GitHub repository, e.g. `ff-tournament-hub`.
2. Upload `index.html`, `style.css`, `app.js`, `config.js`, and `supabase_schema.sql` (plus this guide).
3. In repository Settings → Pages, choose Deploy from a branch → `main` → `/ (root)` → Save.
4. Wait for the Pages URL, then open it and test registration and admin login.

## 5) How match scoring works
- Total team points = placement points + team kills.
- Booyah = placement 1.
- Admin enters each team's result for each match/map.
- Sum of player kills for a team in a match must equal the team's kills.
- MVP ranking is based on total player kills; average kills per entered match is shown.
- Map stats are filtered by selected map.

**Placement points are entered manually** because tournament organizers may use different scoring rules. Set the correct placement points for each result.

## 6) Important notes / current limitations
- The dashboard currently has one tournament's data space. For a new tournament, export/backup the tables and clear old match results/teams before reusing, or extend the schema with tournament IDs.
- Team details in the public directory show approved team names and roster names. Private WhatsApp/payment fields are not displayed publicly.
- The "Details" admin button is a basic JSON popup; a later version can replace it with a detailed editable team profile.
- Payment proof image upload is not included yet; TrxID + sender number are collected.
- This is not an official Garena product and is not affiliated with Garena or bKash.
