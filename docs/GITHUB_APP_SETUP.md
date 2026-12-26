# GitHub App Setup Guide

Source of truth: [`SPEC.md`](SPEC.md) §5.

Ripplecite uses a **GitHub App** with read-only permissions for private and organization repositories, webhooks, and GitHub sign-in. Public repositories can also be imported directly by `https://github.com/{owner}/{repo}` URL without installing the app.

## 1. Create the GitHub App

1. Open **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Configure basic URLs:
   - **GitHub App name:** e.g. `ripplecite-dev` (note the URL slug).
   - **Homepage URL:** `http://localhost:5173` (or your production `APP_URL`).
   - **Callback URL (User authorization / OAuth):**
     - Local: `http://localhost:5173/api/auth/callback/github`
     - Production: `https://<your-domain>/api/auth/callback/github`
   - **Request user authorization (OAuth) during installation:** Enabled.
   - **Setup URL (Redirect on update):**
     - Local: `http://localhost:5173/app/repos/new`
     - Production: `https://<your-domain>/app/repos/new`
3. **Webhook:**
   - **Webhook URL:** `https://<your-domain-or-tunnel>/api/v1/webhooks/github`
   - **Webhook secret:** generate a strong random secret:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
4. **Repository Permissions (read-only):**
   - **Contents:** Read-only
   - **Metadata:** Read-only
   - **Pull requests:** Read-only
   - **Checks:** Read-only
5. **Subscribe to events:**
   - `push`
   - `pull_request`
   - `check_run`
   - `installation`
   - `installation_repositories`
6. Click **Create GitHub App**.

## 2. Generate Credentials

On your app's settings page:

1. Copy the **App ID** and **Client ID**.
2. Click **Generate a new client secret** and copy it.
3. Scroll to **Private keys** → **Generate a private key** (downloads a `.pem` file). **Never commit the `.pem` file.**

## 3. Configure `.env`

```env
GITHUB_APP_ID=<App ID>
GITHUB_APP_SLUG=<URL slug>
GITHUB_APP_CLIENT_ID=<Client ID>
GITHUB_APP_CLIENT_SECRET=<Client Secret>
GITHUB_WEBHOOK_SECRET=<Webhook Secret>
# Single-line PEM with \n escapes:
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
```

## 4. Security Notes

- Installation access tokens are minted on demand using short-lived RS256 App JWTs, cached **only in memory**, and never persisted to PostgreSQL or logged.
- `GET /api/v1/github/setup?installation_id=...` **never trusts the query parameter alone**; it verifies via the user's GitHub OAuth grant (`GET /user/installations`) that the authenticated user can access that installation.
- Webhooks verify `X-Hub-Signature-256` against the raw request body with constant-time `crypto.timingSafeEqual` and deduplicate deliveries by `X-GitHub-Delivery`.
- On `installation` (`suspend` / `deleted`) or `installation_repositories` (`removed`), active jobs are cancelled and all stored code blobs, chunks, embeddings, and graph snapshots for affected repositories are purged immediately.
