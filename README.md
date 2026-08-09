# Clickmark

Visual feedback tool for reviewing websites — pin-based comments, desktop/tablet/mobile
preview, and DOM-anchored markers via a Cloudflare Worker proxy.

## Project structure

```
web-feedback-tool/
├── index.html                        # Markup only
├── css/
│   └── styles.css                    # All styles
├── js/
│   └── app.js                        # App logic (auth, Firestore, pins, proxy client)
├── worker/
│   ├── cloudflare-worker.js          # Cloudflare Worker: proxy + element picker + pin rendering
│   └── wrangler.toml                 # Worker deploy config
└── .github/workflows/
    └── deploy-worker.yml             # Auto-deploys the worker to Cloudflare on push
```

## Hosting

- **Frontend**: static, served via GitHub Pages at `https://hparra07.github.io/webreview/`.
  Any push to `main` updates the live site automatically (GitHub Pages default behavior).
- **Backend**: Firebase (Auth + Firestore) — no server, no build step for the frontend.
- **Proxy**: a Cloudflare Worker that fetches target sites, strips iframe-blocking headers,
  and injects the element picker + pin-rendering script.

## Deploying the Cloudflare Worker automatically

The worker no longer needs to be copy-pasted into the Cloudflare dashboard. A GitHub Action
deploys it automatically whenever something inside `worker/` changes on `main`.

**One-time setup:**

1. In the Cloudflare dashboard, go to **My Profile → API Tokens → Create Token**.
   Use the **"Edit Cloudflare Workers"** template (or a custom token with
   `Account.Workers Scripts: Edit` permission).
2. Copy the generated token.
3. In the GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `CLOUDFLARE_API_TOKEN`
   - Value: paste the token from step 2.
4. Done. From now on, editing `worker/cloudflare-worker.js` and pushing to `main` deploys
   it to `webreview-proxy.<your-subdomain>.workers.dev` automatically — no manual copy-paste.

To trigger a deploy manually (without changing worker code), use the **Actions** tab →
**Deploy Cloudflare Worker** → **Run workflow**.

## Firebase configuration

Firebase config lives in `js/app.js`. The `apiKey` there is a public, client-side identifier
(not a secret — Firebase web API keys are safe to expose; access control is enforced by
Firestore security rules and API key HTTP-referrer restrictions in Google Cloud Console, not
by hiding the key).
