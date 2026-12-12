# GitHub Integration Roadmap

This document outlines how **OG_Submission** can be integrated with GitHub across three layers: project hosting & CI, support desk, and authentication. It is intentionally deferred from the Tier 1 UX work so those changes ship first.

---

## Phase 0 — GitHub as project host & CI (developer experience)

**Goal:** Automate testing, dependency updates, and preview deployments so regressions are caught before they reach users.

### 0.1 Continuous integration workflow
Add `.github/workflows/ci.yml` that runs on every push and pull request:

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: "npm"
      - run: npm ci
      - run: npm run typecheck   # tsc --noEmit
      - run: npm run lint        # next lint
      - run: npm run build       # next build
```

**Why:** The app currently has no CI. A bad merge can break the build and block project creation/uploads for an entire class.

### 0.2 Dependabot
Add `.github/dependabot.yml` to keep `@aws-sdk/*`, `prisma`, `next`, `react`, and `tailwindcss` current:

```yaml
version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
    open-pull-requests-limit: 10
```

**Why:** The repo uses `@prisma/^8.0.0-rc.43` (a release candidate) and Next.js 15 — both move fast and benefit from automated update PRs.

### 0.3 Vercel preview deployments
Connect the GitHub repo to Vercel so every PR gets a preview URL.

**Why:** Managers can test sprint changes (deadline, visibility, allowed sources) on a live preview before merging to `main`, reducing "it worked on my machine" support issues.

---

## Phase 1 — GitHub Issues as the support desk

**Goal:** Turn ad-hoc support emails / DMs into trackable, triageable issues.

### 1.1 "Report a problem" button
Add a button in the project workspace (`/project/[code]`) and watch page (`/watch/[watchId]`) that:

1. Gathers context: project code, watch ID, member ID, browser/OS, steps to reproduce, expected vs. actual behavior.
2. Deep-links to a pre-filled GitHub issue:

```
https://github.com/the-lethalcoder/OG_Submission/issues/new?template=bug_report.md
  &title=[BUG]&body=...
```

### 1.2 Bug report template
Create `.github/ISSUE_TEMPLATE/bug_report.md`:

```markdown
---
name: Bug report
about: Report a problem with OG_Submission
title: "[BUG] "
labels: ["bug", "needs-triage"]
---

## What happened

## What you expected to happen

## Steps to reproduce

## Environment
- Project code: 
- Watch ID (if applicable): 
- Member ID: 
- Browser / OS: 
- App URL (local / vercel): 

## Screenshots / console errors
```

### 1.3 Optional: server-side issue creation
For users who don't have GitHub accounts, add a lightweight serverless endpoint that creates an issue using a GitHub App installation token or a PAT stored as a Vercel environment variable (`GITHUB_TOKEN`).

**Why:** Most support load comes from students who can't log in or upload. A structured issue gives maintainers reproduction steps instead of "my video won't upload."

---

## Phase 2 — GitHub OAuth as sign-in (authentication)

**Goal:** Replace/inaugurate the custom Project Code + Member ID + password scheme with GitHub OAuth, eliminating password-reset support tickets entirely.

### 2.1 Why this matters
Today's auth is a custom HMAC-signed base64url session cookie with scrypt password hashes. There is no self-service password reset (Tier 1 adds a manager-mediated code flow), so lost credentials are the #1 support source. Students already have GitHub accounts.

### 2.2 Recommended approach
Use **Auth.js (NextAuth)** or a lightweight custom GitHub OAuth flow:

1. Manager creates the project and invites members by **GitHub username**.
2. Member signs in with "Continue with GitHub" — no project code or password to remember.
3. App maps the GitHub ID → `members.member_code` (or adds a `github_id` column).
4. Session is a standard JWT/session cookie managed by the auth library.

### 2.3 Migration path
- Run GitHub OAuth **alongside** legacy credentials during a migration window.
- Let managers bulk-invite existing members by GitHub username.
- Members who don't have GitHub can keep using legacy credentials until they migrate.

### 2.4 New schema considerations
Add to `members` table:

```sql
ALTER TABLE members ADD COLUMN IF NOT EXISTS github_id TEXT UNIQUE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS github_username TEXT;
```

And add a unique index on `github_id`.

**Why:** Removes the entire class of "I forgot my Member ID / password" tickets, which is the root cause Tier 1 Item 1 (credential recovery) and Item 2 (unskippable code confirmation) are designed to mitigate.

---

## Phase 3 — CSE470 course scoping (optional, advanced)

**Goal:** Restrict project membership to rostered students so managers don't add every member manually.

### 3.1 GitHub Classroom / org team mapping
- Map a GitHub Classroom assignment team or GitHub org team → an OG_Submission project.
- On sign-in, verify the user is a member of the expected GitHub team before allowing project join.
- Read-only roster sync so the member list populates automatically from GitHub.

**Why:** In a course setting, the instructor/TA controls the roster; students shouldn't be able to guess or share project codes to join other teams.

---

## Implementation order (suggested)

| Order | Item | Effort | Dependencies |
|-------|------|--------|--------------|
| 1 | Phase 0.1 CI workflow | Low | None |
| 2 | Phase 0.2 Dependabot | Low | None |
| 3 | Phase 0.3 Vercel preview | Low | GitHub repo connected to Vercel |
| 4 | Phase 1.1 + 1.2 Report button + template | Medium | GitHub repo |
| 5 | Phase 1.3 Server-side issue creation | Medium | GitHub App / PAT |
| 6 | Phase 2 GitHub OAuth | High | Auth.js or custom OAuth flow; DB migration |
| 7 | Phase 3 Course scoping | High | GitHub org/Classroom API |

---

## Notes

- The repo currently has **no tests**. Before Phase 2 (auth changes), consider adding unit tests for `src/lib/auth.ts`, `src/lib/time.ts`, and `src/lib/video-links.ts` — these are pure functions and easy to cover with Vitest/Jest. That belongs in Phase 0 CI as `npm run test`.
- The app uses `@prisma/client` but has no `schema.prisma`. If auth moves to GitHub OAuth, this is a good time to adopt Prisma Migrate for schema versioning instead of the ad-hoc `ensureSchema()` DDL.
- All GitHub secrets (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN`) should be stored as Vercel Environment Variables, never committed.
