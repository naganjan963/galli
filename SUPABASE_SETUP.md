# Connect galli to Supabase (about 10 minutes)

Until you do this, galli runs in **demo mode**: example people only, and your spot is saved in your browser alone.

## 1. Create the project

1. Sign up or log in at https://supabase.com and click **New project**. The free plan is enough.
2. Pick the region closest to your users: **Mumbai (ap-south-1)**.
3. Set a database password and keep it in your password manager. galli never needs it.

## 2. Create the tables and security rules

1. In the project, open **SQL Editor → New query**.
2. Paste in the whole of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.

This creates:
- `profiles`: one row per person on the map. Anyone can read it. You can only add, change or delete your own row.
- `waves`: "say hi". Only the sender and the receiver can see a wave, and you can wave at the same person at most once a minute.
- `checkins`: "I'm working from this café right now". One per person, ending by itself after at most 10 hours (the server sets the start time, so nobody can stretch one). Anyone can see live check-ins; expired ones are hidden automatically.
- `on_the_way`: "I'm heading to this café's table". One per person, picked as 5–30 minutes away. The server sets the times, so it disappears 15 minutes after the arrival time, and it is deleted the moment that person checks in anywhere. Already set up Supabase before this existed? Run `schema.sql` again: it only adds what's missing.
- Live updates for all three, so café counts change without reloading.

## 3. Turn on login

**Email link (works straight away):**
1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to where galli runs, e.g. `http://localhost:5180`, and later your real domain.
3. Add the same URL under **Redirect URLs**.

**Google (optional):**
1. Go to **Authentication → Sign In / Providers → Google** and switch it on.
2. Paste in a Google OAuth client ID and secret. Supabase's page links to the steps for creating them in Google Cloud Console.
3. In Google Cloud Console, add the callback URL that Supabase shows you.

If you skip Google, the Google button just shows an error and email login still works.

### Optional: Continue with LinkedIn

People can sign in with their own LinkedIn account. LinkedIn then shares their name, email and photo with galli, and galli fills in their name.
1. At https://www.linkedin.com/developers/apps, create an app and add the **Sign In with LinkedIn using OpenID Connect** product.
2. Under **Auth**, add the redirect URL `https://<your-project>.supabase.co/auth/v1/callback`.
3. In Supabase, open **Authentication → Providers → LinkedIn (OIDC)**, turn it on, and paste the Client ID and Client Secret.

LinkedIn doesn't share a person's job title or company through sign-in, so they still type those in. galli never reads anyone else's LinkedIn profile.

## 4. Paste your keys into the app

1. Go to **Project Settings → API** and copy the **Project URL** and the **anon / publishable** key.
2. Put them in `public/config.js`:

```js
export const SUPABASE_URL = 'https://xxxx.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ…';   // or sb_publishable_…
```

The anon key is meant to be public, because the row-level security rules from step 2 protect the data. **Never** put the `service_role` / secret key in this file or anywhere in `public/`.

Reload the page. The badge next to the logo changes from **DEMO** to **LIVE**.

## How it behaves when live

- **Log in** sends you an email link. Open it on the same device and you come back logged in.
- **Make a profile** saves your name, role and company. Then **I'm working here** checks you in at a café for 1–4 hours with an optional table topic. Everyone in that area sees the café's count go up without reloading, and it goes down by itself when your time is up. **I've left** ends it early.
- **Say hi** to a real person creates a wave. If they're online, they get a toast saying you waved at them.
- Example check-ins (always marked EXAMPLE) keep showing in an area until it has 6 real check-ins. Change `SHOW_EXAMPLES_BELOW` in `public/areas.js` to adjust that.
- **Remove me from the map** deletes your profile row. Deleting a user in the Supabase dashboard (Authentication → Users) removes everything that user created.

## Before you open it to the public

- Turn on **CAPTCHA** (Authentication → Attack Protection). Otherwise bots can create accounts.
- Add a way to report and block people, and a moderator view (the dashboard works at first).
- Write a privacy notice. Check-ins and "on my way" are public by design: they say where someone is, or is about to be, right now. Consider letting people show only "a café in AECS" to strangers, or hiding a check-in's café until someone else has checked in there too.
