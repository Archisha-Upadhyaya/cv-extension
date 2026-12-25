# Job discovery MVP setup

This is an early vertical slice. It needs a reachable Supabase project, a Gemini key, and a deployed HTTPS web app before the whole flow can be verified.

## Database

In the Supabase SQL editor for the intended project, run the migration files in order:

1. `supabase/migrations/00001_initial_schema.sql`
2. `supabase/migrations/00002_preferences_apply_mode.sql`
3. `supabase/migrations/00003_job_discovery.sql`

If migrations 00001 and 00002 have already been applied to this project, run only 00003. Migration 00003 preserves existing matches and applications. Each migration is intended to be run once. Back up any existing important data first. Do not run 00001 against an existing schema that already has its tables.

## Environment

Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in. Set the same variables on the deployed app. Keep everything without the `NEXT_PUBLIC_` prefix private.

### Accounts

Set `ADMIN_EMAILS` to your login. Everyone else has to be approved by you under **Accounts** in the dashboard, where you can also block them and set how many AI tokens they may use per day (150,000 by default). Without `ADMIN_EMAILS`, nobody can sign in.

### Email

Gmail is the simplest option:

1. Turn on 2-Step Verification for the sending Google account.
2. Create an app password at https://myaccount.google.com/apppasswords.
3. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `apps/web/.env.local`.
4. From `apps/web`, run `pnpm email:test you@example.com` to receive a sample digest.

This account only sends you the digest, so it can be a throwaway. Applications open in your own Gmail, filled in, and you press Send. Gmail links cannot attach files, so the resumes are attached to the digest; once `APP_URL` is a public HTTPS address, the prepared email also contains an unlisted link to the resume.

Without any email settings, development writes messages to `apps/web/.outbox/` and sends nothing.

### Gmail drafts with the resume attached (optional)

A plain link cannot attach a file, so this uses Google's API to create the draft in the mailbox you sign in with. No password is needed, and the permission is used for one draft at a time and not stored.

1. At https://console.cloud.google.com, create a project and enable the **Gmail API**.
2. Set up the consent screen (Google Auth Platform) as **External**, leave it in **Testing**, and add your login address as a test user.
3. Create an OAuth client of type **Web application** with the redirect URI `http://localhost:3001/api/google/callback`, plus `https://YOUR_DOMAIN/api/google/callback` once deployed.
4. Put its values in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart.

Google shows an "unverified app" notice, because the app is your own. Choose Continue.

## Scheduled runs

The hourly GitHub workflow `Job digest` does this. It needs one repository secret (Settings, Secrets and variables, Actions):

- **Without a deployed site:** `APP_ENV`, containing the full contents of `apps/web/.env.local`. GitHub then starts the app for a few minutes, runs the daily job and stops it. Links to the website in the digest point to `http://localhost:3001` unless `APP_URL` is set in that file.
- **With a deployed site:** `CRON_URL` (the site's HTTPS origin) and `CRON_SECRET` (the same value as in the app).

GitHub starts scheduled runs late and skips some, so the digest arrives at the first run after your digest time. Update `APP_ENV` whenever you change `.env.local`. To run the daily job on your own computer: `pnpm run digest` in `apps/web`.

For each user whose digest time has passed, the job searches, prepares applications, and sends one digest per day.

## Resume format

Every resume is typeset with LaTeX from `apps/web/latex/resume.tex`, the same way Overleaf does it. Change that file to change the look of all resumes; the text comes from the app and is always escaped. Run `pnpm latex:install` once in `apps/web`: it downloads the engine (Tectonic, pinned by checksum) into `apps/web/.latex` and its fonts into your user cache. Hosting on Vercel would need the engine added to the deployment; a normal server or the GitHub workflow works as is.

Resumes are edited on the page: your own under **My resume**, and the tailored one on the page of each job. A `.tex` file in this format can be uploaded on the profile page and is read exactly.

## How it works

- **No repeats:** a job is emailed once. The same job posted again under another link (same employer or contact, similar title) is recognised and left out. Only unfinished TODOs come back daily.
- **Adding a post by hand:** paste any post, for example from Reddit, under **Found a post yourself?** on the Job matches page.
- **Sources:** the newest posts from up to eight subreddits (through the Arctic Shift archive, which can lag Reddit by days and sometimes refuses requests) and the current Hacker News "Who is hiring?" thread. Each digest aims for ten jobs: seven that take an email or a Reddit message and three that use a website, topped up from the other kind when one runs short. Runs in the four hours before the digest collect jobs in advance. A run reads at most forty posts with Gemini; rejected posts are remembered until the resume or preferences change.
- **Application kit:** each match gets a TL;DR, a fit explanation, the list of what the post requires, an intro, and a tailored two-page resume to download as a PDF. It is stored in `applications.resume_used`. Employers, titles, dates and contact details are copied from the saved resume, and new numbers or skills are rejected. Read the texts before relying on them.
- **TODOs:** video intros come with a speech. They and work samples are repeated in every daily digest until marked as done.
- **Auto-apply:** off by default and enabled under Preferences. It emails the intro and resume only if the address appears in the post, the fit is high enough, there are no red flags and nothing is left for the user to do. Reddit messages and web forms are prepared, but the user sends them.

Not built yet: automatic form filling, sources other than the two above, and rate limits suitable for many users. The old WhatsApp webhook and the files in `apps/web/src/services` are unused.

### Telegram: step by step

1. In Telegram, open `@BotFather`, send `/newbot`, and follow the prompts. Keep the token private.
2. Add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (the bot username without `@`), and a random `TELEGRAM_WEBHOOK_SECRET` to `apps/web/.env.local` and to the deployed app's environment. Generate a secret locally with `openssl rand -hex 32` and copy it directly into both environments; never commit or share it.
3. Deploy the web app with those variables. From the repository root, run `node apps/web/scripts/register-telegram-webhook.mjs https://YOUR_PUBLIC_DOMAIN`. This registers the HTTPS endpoint with Telegram using the local token and secret. The registered secret must match the deployed environment. Registering a webhook replaces any existing webhook on that bot.
4. Sign in on the site, open preferences, select **Connect Telegram**, and press **Start** in the bot. Refresh preferences to confirm the connection. Set your timezone and digest time, then save.
5. For scheduled messages, configure `CRON_URL` and `CRON_SECRET` as GitHub Actions repository secrets after deployment, and enable the workflow. Schedule timing is approximate.

`GEMINI_API_KEY` can contain a comma-separated list of keys, and `GEMINI_FALLBACK_MODELS` a list of models to use when the quota of `GEMINI_MODEL` runs out. When last checked (December 2026), the free tier allowed 20 requests per day for each key and model. A run uses one request for every five posts it reads and one for each application it writes.
