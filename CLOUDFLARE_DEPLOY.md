# Deploying Nataka Holidays on Cloudflare

The site is now ONE Cloudflare Worker (name: `nataka-holidays`) that serves the website,
runs the `/api/*` routes (M-Pesa, emails), serves WhatsApp/Facebook link previews, and runs
the daily reminder job. Nothing about Supabase, M-Pesa or Resend changes.

## 1. Deploy the code (pick ONE way)

### A. From GitHub (recommended: every push redeploys)
1. Put this project in a GitHub repository (`.env` and `.dev.vars` are already git-ignored).
2. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository** → pick the repo.
3. Project name: `nataka-holidays` (must match `wrangler.jsonc`).
4. Build command: `npm run build`   Deploy command: `npx wrangler deploy`
5. Under **Build variables** add (these are baked into the website at build time):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_WHATSAPP_NUMBER`, `SITE_URL`
   (plus `VITE_TURNSTILE_SITE_KEY` / `VITE_IMAGE_TRANSFORMS` if you used them on Vercel).
6. **Save and Deploy.**

### B. From your computer (no GitHub)
Needs Node.js installed. In the project folder:
```
npm install
npx wrangler login
npm run deploy
```
The website's `VITE_` values are read from the `.env` file in the project folder.

## 2. Add the secrets (runtime)
Cloudflare → Workers & Pages → `nataka-holidays` → **Settings → Variables and Secrets** → Add
(choose type **Secret**). Copy the values from Vercel (Project → Settings → Environment Variables):

| Name | Notes |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | needed here too: the API routes read them |
| `MPESA_ENV` | `production` |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET` | from Daraja |
| `MPESA_SHORTCODE`, `MPESA_PASSKEY` | from Daraja |
| `MPESA_TRANSACTION_TYPE`, `MPESA_PARTY_B` | Till setup (`CustomerBuyGoodsOnline` + your Till) |
| `MPESA_CALLBACK_SECRET` | the SAME value as before; it is also stored in the database |
| `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`, `NOTIFY_ADMIN_EMAIL` | emails |
| `CRON_SECRET` | any long random string (new is fine; Vercel's is no longer used) |

`SITE_URL` is already set in `wrangler.jsonc`. Saving a secret redeploys the Worker automatically.

## 3. Attach the domain
Workers & Pages → `nataka-holidays` → **Settings → Domains & Routes → Add → Custom domain**:
add `natakaholidays.co.ke`, then add `www.natakaholidays.co.ke`.
Cloudflare creates the DNS records and the SSL certificate itself. Do NOT add the old Vercel
A/CNAME records. If the DNS table already has an A or CNAME for `@` or `www`, delete it first.

Then add the **Resend email records** (Resend → Domains → your domain shows the exact MX/TXT
values) under Cloudflare → **DNS → Records**, set to **DNS only**. Wait for Resend to say Verified.

## 4. Let M-Pesa reach the callback
Cloudflare's bot protection can block Safaricom's server when it calls
`/api/pay-callback`. Cloudflare → your domain → **Security → Security rules → Create rule**
(Custom rule): *URI Path equals `/api/pay-callback`* → Action **Skip** → tick all security
features (and turn **Bot Fight Mode** off if it is on). The callback URL itself does not change,
so you do not need to touch the Daraja portal.

## 5. Check it works
1. `https://natakaholidays.co.ke` and `www` both load; a deep link such as `/shop` works on refresh.
2. Share a property link on WhatsApp: the preview shows the photo and title.
3. Make a small real M-Pesa payment (KSh 10 booking or shop test): the receipt email arrives and
   the booking turns Paid. If not, look in **Workers → nataka-holidays → Logs** for `pay-callback`.
4. Daily job: Workers → `nataka-holidays` → **Settings → Trigger Events** shows the cron
   (05:00 UTC = 08:00 Nairobi). Logs show `[cron] send-reminders` after each run.

## What changed in the code
- New: `worker/` (the Worker + a small adapter that runs the existing `api/*.js` files unchanged),
  `wrangler.jsonc`, `public/_headers`, `public/.assetsignore`.
- Removed: `vercel.json`. The crawler rewrites, security headers, caching and cron now live in
  `worker/index.js`, `public/_headers` and `wrangler.jsonc`.
- `api/*.js`, the database and the website code are untouched. All 408 tests pass.
- Older guides (DEPLOYMENT.md etc.) still say "Vercel": use this file for hosting.
