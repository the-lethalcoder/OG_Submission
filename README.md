# OG_Submission

A lightweight Next.js + PostgreSQL + Cloudflare R2 web app for team sprint video submissions with full timing transparency, manager-controlled presentation order, and a YouTube-style unified sequential player.

## Features

- **Project & Credential Management:** Create a project with a Project Manager and per-member IDs & passwords (`scrypt` hashed, HMAC-signed HTTP-only cookies). Add members, reset/change passwords, or delete the project anytime.
- **Timezone-Accurate Timing Transparency:** Defaults to `Asia/Dhaka (GMT+6)`, and the Project Manager can switch the project's timezone anytime — updating all live clocks, sprint deadlines, submission timestamps, audit logs, and watch pages.
- **Large Video Uploads (>250 MB via R2 S3 API):** Files ≤ 50 MB upload via a single presigned `PUT`; files > 50 MB automatically use S3 Multipart Upload (25 MB parts, 3-way concurrency, automatic retries).
- **Strict 5 GB Free-Tier Protection:** Enforces a hard **5 GB overall storage cap** across the bucket (pre-upload quota check + post-upload R2 `HeadObject` size verification) to keep you safely inside Cloudflare R2's 10 GB/month free tier.
- **Unified Sequential Player (`/watch/[watchId]`):** Generates a YouTube-style shareable watch link (public by default, toggleable to private by the Project Manager) that plays all members' videos one after another in a single player with a multi-segment timeline, fullscreen mode, keyboard shortcuts (`Space`/`K`, `F`, `M`), and HTTP `206 Partial Content` 2 MB byte-range chunk streaming.
- **Connection & Cache Optimization:** Single-query `json_agg` SQL reads, low connection pool cap (`PG_POOL_MAX=3`), two-tier in-memory + Next.js Data Cache with tag invalidation, and a daily Vercel Cron keep-alive for free-tier PostgreSQL.

---

## Tech Stack

- **Framework:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS v4
- **Database:** PostgreSQL (`pg`) — tested with Aiven.io PostgreSQL
- **Object Storage:** Cloudflare R2 via AWS S3 SDK (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`)

---

## Step 1: Clone & Install

```bash
git clone https://github.com/the-lethalcoder/OG_Submission.git
cd OG_Submission
npm install
```

---

## Step 2: Set Up Your Own PostgreSQL Database (Aiven.io or Any Postgres)

1. Sign in to [Aiven.io](https://aiven.io/) (or any PostgreSQL provider like Neon, Supabase, or local Postgres).
2. Create a new **PostgreSQL** service (the free tier works).
3. In the service **Overview**, copy the **Service URI** (`postgres://avnadmin:PASSWORD@HOST:PORT/defaultdb?sslmode=require`).
4. Keep `PG_POOL_MAX="3"` in `.env` so serverless instances stay well below Aiven free-tier connection limits.
   *(Note: [src/lib/db.ts](src/lib/db.ts) automatically handles Aiven's SSL certificate chain and strips `sslmode` from the parsed URL so `pg` connects cleanly.)*

---

## Step 3: Set Up Your Own Cloudflare R2 Bucket

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and open **R2 Object Storage**.
2. Click **Create bucket** (e.g. `og-submission-videos`).
   - Keep **Public Access (`r2.dev`) disabled** if you want Private sprint links to protect raw video files (recommended — the app streams securely through `/api/watch/[watchId]/stream/[submissionId]` with HTTP 206 chunks).
3. **Create an S3 API Token:**
   - Go to **R2 Object Storage → Manage R2 API Tokens → Account API Tokens → Create Account API token**.
   - Set **Permissions** to **Object Read & Write**.
   - Scope it to your specific bucket.
   - Save the generated **Access Key ID**, **Secret Access Key**, and your **S3 API Endpoint** (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`).
4. **Configure Bucket CORS (Required for browser uploads):**
   - Open your bucket → **Settings → CORS Policy → Edit CORS policy**.
   - Paste the JSON below (include `http://localhost:3000` for local dev and your production Vercel URL):

   ```json
   [
     {
       "AllowedOrigins": [
         "http://localhost:3000",
         "https://your-app.vercel.app"
       ],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   *(Important: `"ExposeHeaders": ["ETag"]` is mandatory for S3 Multipart Uploads on videos > 50 MB.)*
5. **Recommended Free-Tier Safety Rule (Optional):**
   - In your bucket **Settings → Object lifecycle rules**, add a rule to **Abort incomplete multipart uploads** after `1` day so cancelled uploads never count toward storage.

---

## Step 4: Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Generate a strong session secret:

```bash
openssl rand -hex 32
```

Fill in `.env`:

```env
# PostgreSQL (Aiven.io)
DATABASE_URL="postgres://avnadmin:PASSWORD@HOST:PORT/defaultdb?sslmode=require"
PG_POOL_MAX="3"

# Cloudflare R2 Storage (S3 API)
R2_ACCOUNT_ID="your_cloudflare_account_id"
R2_S3_ENDPOINT="https://your_cloudflare_account_id.r2.cloudflarestorage.com"
R2_ACCESS_KEY_ID="your_r2_access_key_id"
R2_SECRET_ACCESS_KEY="your_r2_secret_access_key"
R2_BUCKET_NAME="og-submission-videos"
# Leave blank to stream privately via HTTP 206 chunks (recommended)
R2_PUBLIC_URL=""

# Session cookie signing secret (output of: openssl rand -hex 32)
APP_SECRET="paste-your-64-char-hex-secret-here"

# Base URL for sharing links
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# Secret protecting /api/cron/keep-alive in production
CRON_SECRET="pick-a-random-cron-secret"
```

---

## Step 5: Initialize the Database & Run Locally

Run the schema setup script (idempotent — also runs automatically on first app request):

```bash
npm run db:init
```

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Useful checks:
- `npm run typecheck` — TypeScript check (`tsc --noEmit`)
- `npm run build` — Production build
- `GET /api/health` — Database connectivity check

---

## Step 6: Deploy to Vercel (with Daily Aiven Keep-Alive Cron)

1. Push your repository to GitHub and import it in [Vercel](https://vercel.com/).
2. In **Vercel Project → Settings → Environment Variables**, add all variables from `.env` (update `NEXT_PUBLIC_APP_URL` to your `https://...vercel.app` domain).
3. Update your Cloudflare R2 **CORS Policy** `AllowedOrigins` to include your deployed Vercel URL.
4. Deploy. [vercel.json](vercel.json) automatically registers a daily cron job:
   - **Schedule:** `0 0 * * *` (once daily at 00:00 UTC / 06:00 GMT+6)
   - **Endpoint:** `/api/cron/keep-alive` — verifies `Authorization: Bearer <CRON_SECRET>` and runs `SELECT 1` against PostgreSQL so free-tier Aiven services stay active.

---

## How the App Works

1. **Create a Project:** Set a project name, optional project code, timezone, sprint count/deadline, Project Manager credentials, and all team members' IDs and passwords. Save and share the **Project Code**.
2. **Submit or Replace Videos:** Each member (including the Project Manager) logs in with `Project Code + Member ID + Password`, picks a Sprint tab, and uploads their video directly to R2. Re-uploading replaces the previous video in R2 and updates the timestamp & audit log.
3. **Arrange Serial & Privacy:** The Project Manager sets the sequential playback order (`Up` / `Down` → `Save serial`), edits deadlines/timezone, and toggles the `/watch/[watchId]` link between **Public** and **Private**.
4. **Watch Together:** Opening `/watch/[watchId]` plays every submitted clip seamlessly back to back in one unified player with a segmented timeline and live submission timing transparency.
