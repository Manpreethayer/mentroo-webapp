# Deploy a private Mentroo demo from a Mac

Run these steps from the current checkout. No Git push, GitHub Actions, AWS account, Terraform
apply or running local server is needed. Your Mac can go offline after deployment.

Use a **new** Supabase project, Railway project and Vercel project. Use synthetic data only.
The policies are drafts. Vercel protects the web UI. Railway endpoints are internet-facing and
use the app's authentication and access controls. Published profiles and their public API data
can still be accessed directly. A private demo link does not make every service private.

## 1. Prepare your Mac

Use Node 24 and pnpm 10.34.9 from this checkout. If your existing tools already work, keep them.
Install the provider CLIs once. These examples use Vercel CLI 69.10.0 and Railway CLI 5.91.2.
[Railway CLI installation](https://docs.railway.com/cli) includes a Homebrew option.

```sh
cd "$HOME/Desktop/Mentroo"
node -v
pnpm -v
pnpm install --frozen-lockfile
npm install -g vercel@69.10.0
brew install railway
vercel login
railway login
pnpm demo:test
```

The last command uses simulated providers. It needs no login. Keep the two CLI sessions on
your Mac. Do not paste account tokens into the source tree. If you already have the CLIs,
check their versions and skip installation.

## 2. Reserve one stable web address

Choose an available project name starting with `mentroo-demo-`. Use your Vercel team **slug**.
For example, replace both values below. Run these commands once.

```sh
TEAM=my-team-slug
PROJECT=mentroo-demo-example
vercel project create "$PROJECT" --scope "$TEAM"
vercel project update "$PROJECT" --scope "$TEAM" --framework nextjs \
  --root-directory apps/web --source-files-outside-root-directory \
  --node-version 24.x --build-command "pnpm run build"
```

In that new project, enable **Settings → Deployment Protection → Vercel Authentication →
All Deployments**. Leave Git disconnected and remove any protection exceptions. Keep the
install command automatic. Use the project address `https://mentroo-demo-example.vercel.app`
if assigned, or attach `demo.mentroo.com` to this demo project and verify DNS. Confirm the
actual domain in Settings → Domains. If the project URL is already taken, choose a unique name.
Use exactly one stable origin everywhere, with no path or trailing slash.

The script uses `vercel deploy --prod` **only on the named demo project** so the URL stays fixed
for CORS, email links, QR codes and local boards. Mentroo's application environment remains
`demo`. It refuses Git-linked projects, other project names and missing all-deployment
authentication. Avoid assigning a real launch domain to this project. See
[Vercel project settings](https://vercel.com/docs/cli/project) and
[deployment protection](https://vercel.com/docs/deployment-protection).

## 3. Create a Supabase demo project

1. Create an empty project in the desired region. Record its 20-character project reference,
   region, database password and **publishable** key starting with `sb_publishable_`.
   Keep the Data API available for the repository's access checks. Do not grant the browser
   roles access to application tables. Use the default asymmetric JWT signing key.
2. In **Connect**, copy two pooler URLs. Use **Session** on port 5432 for migrations on your Mac
   and **Transaction** on port 6543 for Railway. Both use `postgres.PROJECT_REF` as the user.
   Replace the password placeholder, percent-encoding reserved characters in the password only.
   Copy the hostname exactly. Keep the local URL free of query parameters. The script verifies
   TLS. For the Railway URLs append `?sslmode=verify-full` to the plain connection string.
   See [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres).
3. In **Authentication**, set the Site URL to the stable web origin. Enable new users, email
   login, email confirmation and **anonymous sign-ins** for invited guests. Set OTP length to
   **6** and expiry to **600 seconds**. Use [the existing HTML](../supabase/templates/otp.html)
   for Confirm signup, Magic Link and Change Email Address. These must send a code. On macOS,
   `pbcopy < supabase/templates/otp.html` copies the HTML. Set a subject such as “Your Mentroo
   sign-in code”. Configure custom SMTP with a verified sender before testing with external
   recipients. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
   and [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) cover these settings.
4. Create a **Cloudflare Turnstile** widget for the stable hostname without the scheme.
   Use an invisible widget. Put its secret in Supabase Auth CAPTCHA settings and select
   Turnstile. Only its public site key belongs in the Mac config.
   See [CAPTCHA setup](https://supabase.com/docs/guides/auth/auth-captcha).
5. In **Storage**, create a private bucket named `board-files`. Enable S3 compatibility and
   issue credentials for this project. Record the access key ID, secret, region and endpoint
   for the API service only. Use the dedicated storage hostname in
   [Supabase's S3 guide](https://supabase.com/docs/guides/storage/s3/authentication).
   Do not make the bucket public. No copied local data is required.

## 4. Create Railway services

In a new empty Railway project, create or rename an environment to **demo**. Select it before
creating services. Get the project UUID from project settings or the project URL. Add Redis
named **Redis** and two **empty services** named **api** and **collab**. No source repository
connection is needed. Deploy the Redis service.

For each app service, leave the source root at the default and use Dockerfile detection.
Keep one replica, disable sleeping, leave start/build overrides blank and set health check
path to `/readyz`. Set the port variables below and generate a public domain for each under
Networking. Use target port **4100** for api and **4101** for collab. Copy their
`*.up.railway.app` domains. The CLI supplies each service's Dockerfile during upload.
See [Railway domains](https://docs.railway.com/networking/domains/working-with-domains)
and [health checks](https://docs.railway.com/deploy/healthchecks).

**Email invitations need outbound SMTP.** Railway [restricts SMTP to Pro or above](https://docs.railway.com/networking/outbound-networking).
Use a suitable plan for the full demo. Supabase sends login codes separately. A blocked
invitation email leaves the permission in place and the owner can share the link manually.
The hosted API requires valid sender and SMTP settings to start.

## 5. Set your local demo values and Railway secrets

From the repository root create the file once. It is already covered by the existing Git
ignore rules. Do not edit `.env` or `apps/web/.env.local`.

```sh
(umask 077 && touch .env.demo)
chmod 600 .env.demo
nano .env.demo
```

Paste these field names into the empty file and fill in the values.

```dotenv
VERCEL_TEAM=
VERCEL_PROJECT=
WEB_URL=
RAILWAY_PROJECT_ID=
API_URL=
COLLAB_URL=
SUPABASE_REF=
SUPABASE_PUBLISHABLE_KEY=
TURNSTILE_SITE_KEY=
DATABASE_MIGRATION_URL=
```

Use the Vercel team slug, demo project name,
stable web origin, Railway project UUID, API origin (`https://`), collaboration origin
(`wss://`), Supabase reference, publishable key, Turnstile site key and the **session**
pooler URL. Save with Control-O, Return, Control-X. Keep the database password private.

```sh
pnpm demo:setup
```

This checks local settings and prints the public values for each Railway service. Add those
values and the following credentials under the **demo** environment's Variables tab.
Replace every placeholder. Railway's reference to Redis retains the literal dollar sign.

**Both services** use the same database and Redis instance.

```dotenv
APP_ENV=demo
SUPABASE_URL=https://PROJECT_REF.supabase.co
DATABASE_URL=postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:6543/postgres?sslmode=verify-full
REDIS_URL=${{Redis.REDIS_URL}}
```

**API only**

```dotenv
PORT=4100
API_PORT=4100
WEB_URL=https://mentroo-demo-example.vercel.app
INVITE_SECRET=GENERATE_ONCE
INVITE_FROM=invites@your-verified-domain.com
INVITE_SMTP_URL=smtp://SMTP_USER:ENCODED_SMTP_PASSWORD@SMTP_HOST:587
S3_ENDPOINT=https://PROJECT_REF.storage.supabase.co/storage/v1/s3
S3_REGION=YOUR_SUPABASE_REGION
S3_ACCESS_KEY_ID=YOUR_STORAGE_ACCESS_KEY
S3_SECRET_ACCESS_KEY=YOUR_STORAGE_SECRET
S3_FORCE_PATH_STYLE=true
S3_BUCKET_FILES=board-files
```

Generate the invite secret with `openssl rand -hex 32 | pbcopy` and paste it into Railway.
Keep it stable across deployments. Use your SMTP provider's TLS settings and URL-encode the
username and password. Never put a storage secret, SMTP password or Supabase secret key into
Vercel or a public variable.

**Collaboration only**

```dotenv
PORT=4101
COLLAB_PORT=4101
```

Apply the Railway variable changes. Leave `APP`, `GIT_SHA`, `SERVICE_VERSION` and
`NEXT_PUBLIC_MENTROO_FEATURES` unset everywhere. The script generates service-specific
build inputs and supplies Vercel's public variables automatically. No environment file is
uploaded. Confirm both Railway database URLs use the same demo project as the Mac.

## 6. Rehearse, migrate, deploy

```sh
pnpm demo:deploy --dry-run
pnpm demo:migrate
pnpm demo:deploy
```

- The dry run stages current files, including eligible uncommitted and untracked source.
  It makes no provider requests. Review local changes before any real upload.
- Migration reads the existing Drizzle journal. Check the target and type the **demo project
  reference** when prompted. The first run applies migrations through `0019_agreements`.
  Back up an existing demo before upgrading. The script checks the history and Supabase Data
  API permissions. It never runs a reset or imports your local database.
- Deployment checks Vercel protection and the migration history. It uploads API, collaboration
  and web in order. Both Railway services must report the expected version and readiness.
  If a step fails, later steps stop. Successful earlier steps remain deployed. Inspect logs
  and rerun the failed step or the full command. No automatic rollback runs.
- Open the stable URL, sign in to Vercel, then sign in to Mentroo with the emailed code.
  Vercel access and Mentroo accounts are independent. Grant demo attendees access to the
  protected website before sending board invitations. Test in a separate browser first.

## 7. Verify and repeat

Verify that an unapproved browser encounters Vercel authentication. Test a guest join, live
drawing in two browsers, image upload and reload, collection sharing, email invitation,
publishing and unpublishing a synthetic profile, and sign-out. Confirm invitations use the
stable address. Do not promote the demo to public launch.

| Next change             | Command                                     |
| ----------------------- | ------------------------------------------- |
| Web only                | `pnpm demo:web`                             |
| API only                | `pnpm demo:api`                             |
| Collaboration only      | `pnpm demo:collab`                          |
| Shared code or settings | `pnpm demo:deploy`                          |
| New database migrations | `pnpm demo:migrate` then `pnpm demo:deploy` |

Each deployment takes a fresh snapshot. Keep running commands from the repo root. Do not
edit files mid-deploy. For a rollback, restore compatible previous service deployments from
the provider dashboards. Leave additive migrations in place. After the demo revoke access
and stop or remove unused demo resources to avoid ongoing charges.

### If a check stops

- **Project check** — verify the Vercel team slug, project name, Next.js framework, monorepo
  root, inclusion of files outside the root and All Deployments protection.
- **Database** — confirm session versus transaction pooler, project reference, encoded
  password and TLS trust. Inspect Supabase logs. A history mismatch needs investigation.
  Never edit migration history to make the check pass.
- **Data API** — the public key must reach the correct project's REST metadata and no app
  tables. A disabled endpoint can make the result inconclusive. Inspect the configuration
  and grants before proceeding. Do not grant public table access to silence the check.
- **Readiness** — verify the port, Railway domain, database, Redis reference, credentials
  and image version. Do not override the generated build arguments or start command.
- **Sign-in or image error** — check the exact domain, Turnstile settings, OTP templates,
  SMTP delivery and bucket region. Browser storage is origin-specific. Always open the
  stable address instead of a per-deploy URL.
