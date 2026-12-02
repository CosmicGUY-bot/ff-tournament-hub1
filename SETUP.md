# NEXT GEN ESPORTS — Tournament Hub Setup

This repository runs a **multi-tournament** Free Fire registration and results website.

## Features currently in the app

- Multiple tournaments with create, edit, activate/deactivate, archive, restore and safe-delete controls
- Team registration with team logo, four main players and one substitute, optional player photos and battle roles
- Manual bKash payment instructions and TrxID collection
- Admin review of registrations and payments
- Admin team editing and manual team creation
- Match result entry with per-player kill allocation, plus result edit/delete
- Team leaderboard, MVP/player statistics, team/player profiles and map-wise statistics
- Tournament-specific registration, results and settings, with historical team/player profile statistics

## Important safety notes

- This is **not** a payment gateway. bKash payments are manual; verify each TrxID in the official bKash account before approving.
- Never put a Supabase `service_role` key in `config.js` or browser code. The browser key must be the publishable/anon key only.
- Public image uploads use the `tournament-media` bucket. Review uploads and avoid collecting sensitive identity documents.
- The schema file is designed to be re-runnable and adds the multi-tournament table/columns without dropping existing rows. For an existing live project, still take a Supabase backup before applying schema changes.
- Existing legacy team/result rows with no `tournament_id` are not automatically assigned to a tournament. Do not delete them; assign them deliberately after reviewing the data.

## 1. Supabase configuration

1. Create/open your Supabase project.
2. In Project Settings → API, copy the Project URL and publishable (or legacy anon) key.
3. Put those values in `config.js` as `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
4. Never use a `service_role` key in frontend code.
5. Open Supabase → SQL Editor and run `supabase_schema.sql`. For an existing project, take a backup first and review the migration before running it.

## 2. Create an admin account

1. In Supabase → Authentication → Users, create the admin user.
2. Copy the user's UUID.
3. Run this in SQL Editor, replacing the placeholder with that UUID:

```sql
insert into public.admin_users(user_id)
values ('YOUR-AUTH-USER-UUID')
on conflict (user_id) do nothing;
```

Only users listed in `admin_users` can manage tournaments, teams and results.

## 3. Create and activate a tournament

1. Open the website and choose Admin.
2. Sign in with the admin account.
3. In Tournament Management, choose **Create New Tournament**.
4. Enter the tournament name, entry fee, prize pool, game mode, map, slots and payment details.
5. Select the tournament and choose **Make Active** when it is ready for public registration.
6. The public page displays active, non-archived tournaments. Registration is associated with the selected active tournament.

## 4. Team registration and payment review

- Captains submit team details, player names and optional photos, sender number and TrxID.
- Admins verify the payment independently, then approve or reject the registration.
- The website does not verify payments automatically.

## 5. Match scoring

- Total team points = placement points + team kills.
- Booyah is counted when placement is 1.
- Admins enter each team's placement, kills, placement points and individual player kills.
- The sum of individual player kills must equal the team's kill total.
- Placement points are entered manually because organizers may use different scoring systems.
- Admins can edit or delete a saved result if an entry was incorrect.

## 6. Tournament history and deletion

- Archive hides a tournament from the public page while preserving its registrations and results.
- Restore returns an archived tournament as inactive.
- Permanent delete is allowed only when no team registrations or match results are linked to that tournament.
- Back up data before making administrative changes.

## 7. GitHub Pages deployment

1. Keep `index.html`, `style.css`, `app.js`, `config.js`, `supabase_schema.sql` and this guide in the repository root.
2. In GitHub → repository Settings → Pages, select Deploy from a branch, branch `main`, folder `/ (root)`.
3. Save and wait for the published URL.
4. Test public registration, admin login, tournament activation, result entry and result editing.

## Current limitations / future improvements

- Announcement/notice publishing, match schedule with countdown, YouTube live-link management, certificate generation and admin analytics are not currently documented as existing features.
- Live leaderboard updates across visitors, CAPTCHA/rate limiting and result screenshot uploads may be added separately.
- This is an independent community tournament site, not an official Garena or bKash product.
