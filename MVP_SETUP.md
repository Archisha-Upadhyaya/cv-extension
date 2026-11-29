# Job discovery MVP setup

This is an early vertical slice. It needs a reachable Supabase project, a Gemini key, and a deployed HTTPS web app before the whole flow can be verified.

## Database

In the Supabase SQL editor for the intended project, run the migration files in order:

1. `supabase/migrations/00001_initial_schema.sql`
2. `supabase/migrations/00002_preferences_apply_mode.sql`
3. `supabase/migrations/00003_job_discovery.sql`

If migrations 00001 and 00002 have already been applied to this project, run only 00003. Migration 00003 preserves existing matches and applications. Each migration is intended to be run once. Back up any existing important data first. Do not run 00001 against an existing schema that already has its tables.

## Environment

Use `apps/web/.env.example` as the list of required environment variables. Keep the service role, Gemini, cron, and Telegram secrets server-side. Set the same variables on the deployed web app. Use a long random `CRON_SECRET` and a separate random `TELEGRAM_WEBHOOK_SECRET`; Telegram accepts letters, numbers, underscores and hyphens for its webhook secret.

Create a Telegram bot using BotFather, then set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (without `@`), and `TELEGRAM_WEBHOOK_SECRET`. Register the deployed endpoint with Telegram's `setWebhook` method, setting `url` to `https://YOUR_DOMAIN/api/telegram/webhook` and `secret_token` to the same webhook secret. Avoid sharing the bot token or webhook secret. In the web app, save preferences and use Connect Telegram; press Start on the bot's connection link.

## Scheduled runs

After deploying the web app and pushing the workflow yourself, configure GitHub Actions repository secrets `CRON_URL` (the HTTPS site origin without a trailing slash) and `CRON_SECRET` (matching the web app). The hourly workflow calls the protected cron endpoint. Scheduled GitHub workflows can run late; digest delivery is therefore approximate. An execution that terminates after claiming a day may leave that day's run stuck; inspect `digest_runs` if this occurs. Telegram cannot guarantee exactly-once delivery if a request succeeds but the response is lost. The current worker is a bounded early implementation and is not ready for large numbers of users.

## Current behavior and limitations

The manual search and scheduled job use Arctic Shift and Gemini to identify hiring posts. Up to five configured subreddits are queried and at most eight candidates are processed per run. Matching currently uses explicit keyword filtering, with Gemini providing a tentative explanation; it is not semantic ranking. Unknown location and employment fields remain visible. Only Reddit is implemented. Resume editing, manual URL ingestion, X, embedding-based ranking, on-demand cover letters, robust background jobs, and production-grade rate limits are still to be built. Source availability, extracted information, and job links must be verified before use.

The old WhatsApp webhook and automatic application path are disabled in the new workflow. Existing application records remain available.

### Telegram: step by step

1. In Telegram, open `@BotFather`, send `/newbot`, and follow the prompts. Keep the token private.
2. Add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (the bot username without `@`), and a random `TELEGRAM_WEBHOOK_SECRET` to `apps/web/.env.local` and to the deployed app's environment. Generate a secret locally with `openssl rand -hex 32` and copy it directly into both environments; never commit or share it.
3. Deploy the web app with those variables. From the repository root, run `node apps/web/scripts/register-telegram-webhook.mjs https://YOUR_PUBLIC_DOMAIN`. This registers the HTTPS endpoint with Telegram using the local token and secret. The registered secret must match the deployed environment. Registering a webhook replaces any existing webhook on that bot.
4. Sign in on the site, open preferences, select **Connect Telegram**, and press **Start** in the bot. Refresh preferences to confirm the connection. Set your timezone and digest time, then save.
5. For scheduled messages, configure `CRON_URL` and `CRON_SECRET` as GitHub Actions repository secrets after deployment, and enable the workflow. Schedule timing is approximate.

`GEMINI_API_KEY` can contain a comma-separated list of keys. The app chooses the least recently used available key and tries another after key rejection, quota errors, or service unavailability. Cooldowns are local to each server process and reset on restart; keys in the same Google project may share quotas, so limits can still occur. `GEMINI_MODEL` overrides the default preview model, `gemini-3-flash-preview`.
