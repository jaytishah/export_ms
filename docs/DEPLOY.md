# Deploying Jahaaz

This guide takes a fresh Linux server to a running Jahaaz workspace behind HTTPS. It assumes you can run shell commands as an administrator and manage DNS for your domain.

## What runs

| Process | Command | Exposed? | Purpose |
| --- | --- | --- | --- |
| Web | `npm run start -w @jahaaz/web` (port 3000) | Yes, behind your HTTPS proxy | Next.js app. Forwards `/api/*` to the API, so browsers only ever talk to this origin. |
| API | `npm run start -w @jahaaz/api` (port 4000) | **No**, private network only | REST API, sessions, PDFs. |
| Worker | `npm run start:worker -w @jahaaz/api` | No | Background jobs (document issue, imports, clocks, email, outbox relay). |
| PostgreSQL 15+ | — | No | All data, including the job queue and issued PDF bytes. |

Optional: an S3-compatible store for uploaded files (otherwise files live on disk under `DATA_DIR`) and an SMTP relay for email (otherwise mail is written to `DATA_DIR/mail` and **not sent**).

Run **one API instance**. Login throttling is kept in API memory, so several instances would each allow their own attempts. Run one worker; more are safe but unnecessary at this size.

## 1. PostgreSQL

Jahaaz needs two roles. The owner role must have `BYPASSRLS`; check that your database host allows that before choosing a managed service.

```sql
-- As a PostgreSQL superuser. Replace both passwords.
CREATE ROLE jahaaz LOGIN PASSWORD '<owner-password>' CREATEDB BYPASSRLS NOSUPERUSER;
CREATE ROLE jahaaz_app LOGIN PASSWORD '<app-password>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE jahaaz OWNER jahaaz;
GRANT CONNECT ON DATABASE jahaaz TO jahaaz_app;
```

`jahaaz_app` is what the API uses for tenant work, so row-level security always applies to it. `jahaaz` runs migrations and the system jobs. Do not use `infra/local/setup.sql` in production: it sets known development passwords.

## 2. Environment

Set these for the API, worker, migrate and seed commands. The API and worker **refuse to start** in production if any of the marked values are left at development defaults.

| Variable | Example | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Turns on the production checks. |
| `DATABASE_URL` ✱ | `postgres://jahaaz_app:<app-password>@db:5432/jahaaz` | App role. |
| `SYS_DATABASE_URL` ✱ | `postgres://jahaaz:<owner-password>@db:5432/jahaaz` | Owner role. |
| `APP_KEY` ✱ | output of `openssl rand -hex 32` | Seals secrets (MFA keys) and signs download links. **Back it up.** Losing it locks every user out of two-factor sign-in. |
| `COOKIE_SECURE` ✱ | `true` | Session cookies over HTTPS only. |
| `WEB_ORIGIN` ✱ | `https://app.example.com` | Public address; used in invite and reset links. |
| `TRUST_PROXY` | `1` | Number of proxies in front of the API, so client IPs are recorded correctly. |
| `DATA_DIR` | `/var/lib/jahaaz` | Local file storage and captured mail. Needs persistent, backed-up disk. |
| `STORAGE` | `local` or `s3` | With `s3`, also set `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` ✱. |
| `SMTP_URL` | `smtps://user:pass@smtp.example.com:465` | Leave empty only if you accept that no email is sent. |
| `MAIL_FROM` | `Jahaaz <no-reply@example.com>` | Must be allowed by your SMTP provider. |
| `PORT` | `4000` | API port. |

The web process needs only `API_URL` (for example `http://127.0.0.1:4000`), and it is read **at build time**: set it before `npm run build`, and rebuild if the API address changes.

`ALLOW_DEV_SECRETS=true` disables the checks. It exists for the local `docker compose` stack only. Never set it on a server.

## 3. Build, migrate, seed

```sh
git clone <your-repo> jahaaz && cd jahaaz
npm ci
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npx playwright install --with-deps chromium   # PDF rendering
API_URL=http://127.0.0.1:4000 npm run build
npm run db:migrate
npm run db:seed:reference             # countries, currencies, ports, HS codes, Incoterms, rules
```

Set `PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright` for the API and worker too, so the service user can find Chromium.

In production the seed never creates the demo workspaces (they have published passwords). Regulatory values in the seed are marked **SAMPLE**. Verify each one under Regulatory rules before relying on it.

## 4. Run the processes

Use systemd, a process manager, or containers. A systemd unit for the API looks like this; the worker and web units differ only in `ExecStart`.

```ini
[Unit]
Description=Jahaaz API
After=network-online.target

[Service]
User=jahaaz
WorkingDirectory=/opt/jahaaz
EnvironmentFile=/etc/jahaaz/env
ExecStart=/usr/bin/npm run start -w @jahaaz/api
Restart=always

[Install]
WantedBy=multi-user.target
```

Health checks:

- `GET http://<api>:4000/health`: process is up.
- `GET http://<api>:4000/ready`: process is up and the database answers. Use this one for load balancers and restarts.
- `GET http://<api>:4000/metrics`: request counts and timings (keep it private).

## 5. HTTPS proxy

Point your domain at the server and proxy only the web process. Example for Caddy, which obtains certificates automatically:

```
app.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Notifications use server-sent events under `/api/v1/notifications/stream`. If your proxy buffers responses, turn buffering off for that path.

Then open `https://app.example.com/signup` to create the first workspace. The owner must enrol two-factor sign-in before using it.

## 6. Containers (alternative)

The `Dockerfile` builds one image for API, worker and web. It runs as the non-root `node` user and includes Chromium.

```sh
docker build --build-arg API_URL=http://api:4000 -t jahaaz .
docker run --env-file /etc/jahaaz/env jahaaz npm run db:migrate
docker run --env-file /etc/jahaaz/env jahaaz npm run db:seed:reference
docker run -d --env-file /etc/jahaaz/env -v jahaaz-data:/app/.data --name api jahaaz npm run start -w @jahaaz/api
docker run -d --env-file /etc/jahaaz/env -v jahaaz-data:/app/.data --name worker jahaaz npm run start:worker -w @jahaaz/api
docker run -d -p 127.0.0.1:3000:3000 --name web jahaaz npm run start -w @jahaaz/web
```

Put the containers on one network so `api` resolves. `docker-compose.yml` in the repository is a **local** production-mode stack with development secrets, not a deployment file.

## 7. Backups and restore

Back up all three together, on a schedule, and test a restore:

1. **Database:** `pg_dump -Fc -U jahaaz jahaaz > jahaaz-$(date +%F).dump`. Issued PDFs and their snapshots are inside the database.
2. **Files:** `DATA_DIR/files`, or your S3 bucket with versioning on.
3. **`APP_KEY`:** store it in your password manager, separate from the backups.

Restore with `pg_restore -d jahaaz --clean <file>`, put the files back, start with the same `APP_KEY`.

## 8. Upgrades

```sh
git pull && npm ci && API_URL=http://127.0.0.1:4000 npm run build
npm run db:migrate          # safe to run repeatedly
systemctl restart jahaaz-api jahaaz-worker jahaaz-web
```

Take a database backup before every upgrade. Migrations only add or change schema; there is no automatic rollback, so restore the backup to go back.

## Before go-live checklist

- [ ] Strong, unique database passwords; `APP_KEY` generated and stored safely.
- [ ] `/ready` returns `{"ok":true}` through your monitoring.
- [ ] HTTPS works and `http://` redirects to it.
- [ ] Email arrives: invite a test user.
- [ ] A test restore from last night's backup succeeds.
- [ ] Every SAMPLE regulatory rule, LUT, number series and exchange rate has been checked by your compliance owner.
- [ ] CI is green on the commit you are deploying.
