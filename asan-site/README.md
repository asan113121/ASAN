# ASAN website + backend

A static site (`public/`) with a serverless backend (`netlify/functions/`) for enquiries and a private lead dashboard.

```
public/                  the website (index.html, css, js, admin/)
  js/config.js           public business details (WhatsApp, email, Instagram)
  admin/                 lead dashboard UI  ->  yoursite/admin
netlify/functions/
  submit-enquiry.mjs     POST /api/enquiry   (validate, spam checks, store, alerts)
  admin.mjs              /api/admin/*        (login, leads, status/notes, delete, CSV)
  lib/                   validation, security, storage, notifications
netlify.toml             publish folder, functions folder, security headers
.env.example             the secret settings you must add in Netlify
test/                    automated tests  (npm install, then npm test)
```

## How it works

1. A visitor submits the form. The function validates it again on the server, checks spam traps (hidden field, minimum fill time, 5 enquiries per visitor per hour), and saves the lead in Netlify Blobs.
2. You get an email (Resend) and a Telegram message with a one-tap WhatsApp reply link. If an alert provider fails, the lead is still saved and the dashboard shows which alert failed.
3. You manage leads at `/admin`: filter by status (New, Contacted, Won, Lost), search, add private notes, delete, export CSV.
4. Raw IP addresses are never stored, only a salted hash used for rate limiting.

## Deploy (GitHub + Netlify)

Netlify Drop (drag and drop) does not run functions. Use Git deploys.

### 1. Put the project on GitHub
1. Create a free account at github.com, then click **New repository** (private is fine). Name it `asan-website`.
2. On the empty repo page click **uploading an existing file**.
3. Unzip this project and drag **everything inside the folder** into GitHub (not `node_modules` if it exists). Make sure `netlify`, `public`, `test`, `netlify.toml`, `package.json` and `.gitignore` all appear. Click **Commit changes**.

### 2. Create the Netlify site
1. Sign in at app.netlify.com. Choose **Add new project, then Import an existing project, then GitHub** and pick `asan-website`.
2. Netlify reads `netlify.toml`, so leave the build command empty. The publish directory should show `public`. Click **Deploy**.
3. The first deploy will work, but the admin and alerts need the settings below. Do step 3 next, then redeploy.

### 3. Add the secret settings
In Netlify open **Project configuration, then Environment variables, then Add a variable** and add each one (names exactly as written):

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | the password you will use at /admin (12+ characters) |
| `SESSION_SECRET` | a random string of 40+ characters (e.g. mash the keyboard, or run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `RESEND_API_KEY` | from resend.com, API Keys, Create API key |
| `OWNER_EMAIL` | the email you signed up to Resend with (the free sandbox sender can only deliver to that address) |
| `TELEGRAM_BOT_TOKEN` | from @BotFather (see below) |
| `TELEGRAM_CHAT_ID` | your chat id (see below) |

Then go to **Deploys, Trigger deploy, Deploy project without cache** so the functions pick up the settings.

### 4. Telegram bot (2 minutes)
1. In Telegram search for **@BotFather**, send `/newbot`, follow the prompts, and copy the **token** it gives you.
2. Open a chat with your new bot and send it any message, such as "hi".
3. In a browser open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` (replace `<YOUR_TOKEN>`). Find `"chat":{"id":123456789` and copy that number. That is `TELEGRAM_CHAT_ID`.

### 5. Test it
1. Open your site and send a test enquiry. Wait at least a few seconds after the page loads, because instant submissions are treated as bots.
2. You should get an email and a Telegram message, and the lead should appear at `yoursite.netlify.app/admin`.

## Visitor confirmation email (when you own a domain)

Resend's free sandbox cannot email your visitors. After you buy a domain, verify it in Resend (Domains), then add these two variables and redeploy:
- `FROM_EMAIL` = `ASAN <hello@yourdomain.com>`
- `AUTOREPLY_ENABLED` = `true`

Until then the auto-reply stays off and nothing breaks.

## Changing things

- Public details (WhatsApp number, email, Instagram, budget ranges): `public/js/config.js`.
- Allowed services are listed in both `public/index.html` and `netlify/functions/lib/validate.mjs`. If you rename a service, change it in both places.
- Rate limits: constants at the top of `submit-enquiry.mjs` and `admin.mjs`.
- Replace `https://www.example.com` in `public/index.html`, `public/robots.txt` and `public/sitemap.xml` with your real domain.

## Run the tests

```
npm install
npm test
```

The tests use an in-memory store and mocked email/Telegram. They cannot prove your real Resend, Telegram or Netlify settings are correct, so always send one live test enquiry after deploying.
