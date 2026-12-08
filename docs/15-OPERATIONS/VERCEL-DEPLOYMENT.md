# Deploying SyncLayer on Vercel

Everything runs in one Vercel project, on one address: the web application as static files, and the API with its WebSockets as one function (`api/server.mjs`). The database, Redis and email come from outside services, all of which have free tiers.

**Status:** the build was run with Vercel's own command line (`vercel build`) and the resulting function was tested locally. It has **not** been deployed to Vercel itself, and Atlas, a hosted Redis and a real mail provider have not been tried. See "What was verified" at the end.

## 1. Push the code

Commit the changes and push to GitHub. `.env` and `backups/` are ignored and must stay that way.

## 2. Create the services

Pick regions close to each other. `vercel.json` runs the function in Mumbai (`bom1`); change `regions` if your database is elsewhere.

### Database: MongoDB Atlas

1. Create a free cluster (AWS Mumbai, `ap-south-1`).
2. Create a database user with a long random password.
3. Under network access, allow `0.0.0.0/0`. Vercel has no fixed addresses on the free plan, so the password is what protects the database.
4. Copy the connection string and add the database name before the `?`:
   `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/synclayer?retryWrites=true&w=majority`

### Redis

Create a Redis database (for example Upstash, from Vercel's Marketplace). Use the **`rediss://` connection string**, not the `https://` REST address. Redis is required here: it keeps people on different server instances in step.

### Email (SMTP)

Any SMTP provider. Without it the site works, but invitations, password resets and verification mail never arrive. With Gmail, create an app password (needs 2-step verification): host `smtp.gmail.com`, port `465`, `SMTP_SECURE=true`.

## 3. Import into Vercel

Add a new project, import the repository and leave the root directory as the repository root. Do not change the build settings: `vercel.json` provides them. Fluid compute (on by default for new projects) is required for WebSockets.

## 4. Environment variables

Add these for the **Production** environment before the first deployment. Preview deployments given the same values would write to your live database.

| Name | Value |
|---|---|
| `MONGODB_URI` | the Atlas connection string |
| `REDIS_URL` | the `rediss://` string |
| `JWT_ACCESS_SECRET` | a new random value (below) |
| `JWT_REFRESH_SECRET` | another one |
| `CRON_SECRET` | another one |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | from the mail provider |
| `MAIL_FROM` | for example `SyncLayer <you@example.com>` |

Run this once per secret. Do not reuse the values from your local `.env`.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Not needed: `NODE_ENV`, `APP_URL`, `CORS_ORIGIN`, `STORAGE_DRIVER`. The application derives them on Vercel. **If you add a custom domain**, set `APP_URL` and `CORS_ORIGIN` to `https://your.domain` so email links use it.

## 5. Deploy and check

1. Deploy, then open `https://<project>.vercel.app/readyz`. Expect `{"status":"ready","db":true}`.
2. Create an account and press **Explore a sample workspace**.
3. Invite a second account and check that the email arrives.
4. Open one document in a normal and a private window and type in both.
5. Leave it open for more than five minutes and type again: it should still sync.

## What behaves differently on Vercel

| Topic | Behaviour |
|---|---|
| Live connections | Vercel ends each WebSocket after 5 minutes on the free plan. The app reconnects by itself; cursors and presence may blink. On a paid plan, raise `maxDuration` in `vercel.json` |
| Background jobs | There is no worker. Email is sent right after the request; retries and reminders run while the site has visitors, and once a day from a scheduled request |
| Files | Stored in MongoDB, at most **4 MB** each, 50 MB per workspace (the free database holds 512 MB in total). For larger storage set `STORAGE_DRIVER=s3` with `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (untested against a cloud bucket); the 4 MB limit remains |
| First request | After a quiet period the first request takes a few seconds |
| Redis outage | Edits are still stored, but people on different instances stop seeing each other live until they reload |
| Logs | The WebSocket address carries a 15-minute access token and may appear in request logs |
| Plan terms | Vercel's free plan is for non-commercial use |

Your local data is not copied: the deployed site starts empty.

## If something fails

Read the function's runtime logs in Vercel.

| Log or symptom | Cause |
|---|---|
| `Missing required production config` | a variable is missing for the Production environment; add it and redeploy |
| `REDIS_URL is required` | missing, or the REST address was used |
| `Server selection timed out` | Atlas network access or password |
| Pages load but documents stay on "Pending sync" | Fluid compute is off, or WebSocket requests are failing: check the logs for `/collab` |
| No email | SMTP values; Gmail needs an app password |
| Invitation links point to the wrong address | set `APP_URL` |

To go back, redeploy an earlier deployment from the Vercel dashboard. Nothing here changes the database structure.

## What was verified

Locally, in December 2026:

* `vercel build` (CLI 68.9.0, Linux) completes: Node 22, one function with `maxDuration` 300, routes, headers and the daily job registered.
* `apps/api/test/vercel.test.ts`: two separate server processes sharing MongoDB and Redis. Edits, presence, restore and trashing cross instances; email goes out with no worker; files, rate limits and the job endpoint behave. With the Redis relay switched off, the editing tests fail, so they do test it.
* The built function, run as two instances behind a stand-in for Vercel's routing: 22 of 22 browser tests passed, and editing survived repeated forced disconnects.

Not verified: a real Vercel deployment, including how its edge delivers WebSocket upgrades through the rewrites; MongoDB Atlas; a hosted Redis; a real SMTP provider.

To rerun the two-instance test, start the test services and then:

```powershell
$env:MONGODB_URI='mongodb://127.0.0.1:27018/synclayer_it?directConnection=true'; $env:REDIS_URL='redis://127.0.0.1:6380'; npm test -w @synclayer/api
```

## Sources

* <https://vercel.com/docs/functions/websockets>
* <https://vercel.com/docs/functions/limitations>
* <https://vercel.com/docs/cron-jobs/usage-and-pricing>
