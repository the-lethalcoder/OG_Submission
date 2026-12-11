# OG_Submission

Lightweight Next.js + PostgreSQL sprint video submission portal with GMT+6 (`Asia/Dhaka`) timing transparency, Cloudflare R2 direct uploads, manager-controlled presentation ordering, and a YouTube-style unified sequential player.

## Setup

1. Copy `.env.example` to `.env` and fill in your Aiven.io PostgreSQL and Cloudflare R2 credentials:
   ```bash
   cp .env.example .env
   ```
2. Initialize database tables (also runs automatically on first request):
   ```bash
   npm run db:init
   ```
3. Configure CORS on your Cloudflare R2 bucket so browsers can upload videos directly via presigned PUT URLs:
   ```json
   [
     {
       "AllowedOrigins": ["http://localhost:3000", "https://your-domain.com"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
4. Start the app:
   ```bash
   npm run dev
   ```

## Vercel Cron (Aiven.io Keep-Alive)

[vercel.json](vercel.json) runs a daily cron (`0 0 * * *` UTC, 06:00 GMT+6) hitting `/api/cron/keep-alive` to execute `SELECT 1` against your Aiven.io PostgreSQL database so free-tier services stay active. Set `CRON_SECRET` in Vercel Environment Variables to protect the endpoint.
