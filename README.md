# GitView

A full-stack application for viewing a team's git activity (commits, file changes, pull requests) per course and repository. Built with **React, Express, Node.js, and PostgreSQL**, using **Prisma Next** to access the database and **Auth0** for login.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, React Router, Auth0 (`@auth0/auth0-react`)
- **Backend:** Node.js, Express, TypeScript, Prisma Next (`@prisma/orm-postgres`)
- **Database:** PostgreSQL 15 or newer

## Quick Start (summary)

1. Install the [prerequisites](#prerequisites), then clone the repo and `npm install` in `backend/` and `frontend/` (steps 1-2).
2. Start PostgreSQL (step 3), create `backend/.env` from the example (step 4), and run `npx prisma db init` in `backend/` (step 5).
3. Set up **Auth0** ([Authentication](#authentication)) and a **GitHub App** ([GitHub App](#github-app)). The app cannot be used without both: Auth0 for sign-in, the GitHub App to add a course and load its repositories.
4. Run `npm run dev` in `backend/` and in `frontend/`, open `http://localhost:5173`, and follow [First Run](#first-run).

The detailed steps follow.

## Prerequisites

Install the following before getting started:

- [Node.js](https://nodejs.org/) 22 or newer, and npm
- [Git](https://git-scm.com/) (the backend also uses it to clone repositories for analysis; it must be on your `PATH`)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or another working Docker engine) to run PostgreSQL locally. Any PostgreSQL 15+ server works too; just point `DATABASE_URL` at it.
- A [GitHub](https://github.com/) account. It is used to sign in, and to own or administer the GitHub organization whose repositories you want to view.
- An [Auth0](https://auth0.com/) tenant (see [Authentication](#authentication))
- A GitHub App you can install on that organization (see [GitHub App](#github-app))

## 1. Clone the Repository

```bash
git clone https://github.com/gitview-mqp-2026/gitview.git
cd gitview
```

The project is organized as follows:

```text
gitview/
├── frontend/              # React + Vite frontend
│   └── src/
│       ├── pages/
│       └── components/
└── backend/               # Express + Prisma Next backend
    ├── migrations/        # On-disk database migrations
    ├── .repos/            # Bare clones of analyzed repos (generated, gitignored)
    └── src/
        ├── index.ts       # API routes
        ├── lib/           # Analysis, ingestion, and stats logic
        ├── scripts/       # CLI scripts (e.g. ingest-git-log.ts)
        └── prisma/
            └── contract.prisma
```

## 2. Install Dependencies

From the repository root:

```bash
cd backend
npm install
cd ../frontend
npm install
cd ..
```

> `frontend` and `backend` each have their own `package.json`. There is nothing to install at the repository root.

## 3. Start PostgreSQL

The following command starts a PostgreSQL 17 container for local development:

```bash
docker run --name gitview-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=gitview \
  -p 127.0.0.1:5432:5432 \
  -v gitview-postgres-data:/var/lib/postgresql/data \
  -d postgres:17
```

If you've created this container before, start it instead:

```bash
docker start gitview-postgres
```

> The username and password above are **development-only examples**. Do not use them for a public database. If port 5432 is already occupied, change the left side of the port mapping (for example `5433:5432`) and update `DATABASE_URL` below.

## 4. Configure Environment Variables

Copy the example file (macOS/Linux/Git Bash: `cp`; Windows PowerShell: `Copy-Item`) and edit it:

```bash
cp backend/.env.example backend/.env
```

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/gitview"

# Public Auth0 SPA configuration (see Authentication below)
VITE_AUTH0_DOMAIN="your-tenant.us.auth0.com"
VITE_AUTH0_CLIENT_ID="your-auth0-spa-client-id"

# GitHub App (see GitHub App below)
GITHUB_APP_ID="123456"
GITHUB_APP_PRIVATE_KEY_PATH="./github-app.private-key.pem"
GITHUB_APP_SLUG="your-github-app-name"
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `VITE_AUTH0_DOMAIN`, `VITE_AUTH0_CLIENT_ID` | Yes | Auth0 SPA settings. Without them every page, including `/login`, shows "Auth0 is not configured". |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY_PATH` | Yes, to add courses | Lets the backend act as your GitHub App. The key path is relative to the directory you run the backend from (`backend/`). |
| `GITHUB_APP_SLUG` | Recommended | Shows the "Install the GitView GitHub App" link in the Add Course form. |
| `GITHUB_INSTALLATION_ID` | No | Fallback installation for older courses that have no linked organization. |
| `PORT` | No | API port (default `3001`). |

There is a **single** `.env` file, at `backend/.env`. The backend reads `DATABASE_URL` from it, and Vite is configured to load the `VITE_` values from the same directory, so there is no `frontend/.env`. 

**Never commit `.env` files or credentials to Git.** Only variables prefixed with `VITE_` are exposed to the browser, so never put secrets in them.

## 5. Set Up the Database

From the `backend` directory, with PostgreSQL running:

```bash
cd backend
npx prisma db init
```

This creates every table declared in the data contract ([`backend/src/prisma/contract.prisma`](backend/src/prisma/contract.prisma)) and signs the database with it so the app can query it. It reads the connection string from `DATABASE_URL` in `backend/.env`.

> **Note:** `npx prisma db migrate` (replaying `backend/migrations/`) currently fails on an empty database, because the `add_course` migration references a table the baseline migration doesn't create. Use `db init` for a fresh local database.

### After pulling a branch

If the pulled branch changed `contract.prisma` (new tables or columns), your existing local database is out of date and queries fail with errors like `column course.weightsUpdatedAt does not exist`. From `backend/`, preview and then apply the changes:

```bash
npx prisma db update --dry-run   # list what would change
npx prisma db update             # apply it to your existing database
```

Then restart the backend. On a brand-new empty database, use `npx prisma db init` (step above) instead; replaying migrations with `prisma db migrate` doesn't work on an empty database (see the note above).

To confirm the database matches the contract:

```bash
npx prisma db verify
```

## 6. Run the Application

Open two terminals from the repository root.

**Terminal 1: Backend**

```bash
cd backend
npm run dev
```

Expected API URL: `http://localhost:3001`.

**Terminal 2: Frontend**

```bash
cd frontend
npm run dev
```

Open the URL displayed by Vite, typically `http://localhost:5173`. The frontend calls the API with relative URLs such as `/courses` and `/repositories`, and Vite proxies those paths to `http://localhost:3001` (see [`frontend/vite.config.js`](frontend/vite.config.js)). If you change the backend `PORT`, update the proxy target as well.

To check the backend directly, visit:

```text
http://localhost:3001/repositories
```

If your database is empty, the endpoint should return `[]`.

## Authentication

The React frontend uses Auth0 Universal Login. Visitors are sent to the public
`/login` page before they can access `/` or `/team`; after authentication they
return to the protected page they originally requested.

1. In Auth0, create an application with the **Single Page Application** type.
2. In that application's settings, add `http://localhost:5173` to:
   - Allowed Callback URLs
   - Allowed Logout URLs
   - Allowed Web Origins
3. Under **Authentication > Social**, enable the **GitHub** connection and turn it on for this application (Applications > your app > Connections). The login page has a single **Continue with GitHub** button and no other sign-in method, so this connection is required.
4. Copy the application's domain and client ID into `VITE_AUTH0_DOMAIN` and `VITE_AUTH0_CLIENT_ID` in `backend/.env`. Do not add an Auth0 client secret to a `VITE_` variable because those values are included in the browser bundle.
5. Restart `npm run dev` in `frontend` after changing `.env`.

> Login is enforced in the browser only. The backend API itself does not check who is calling it, so do not expose it to untrusted networks.

For a deployed environment, add its origin (for example,
`https://gitview.example.com`) to the same three Auth0 settings and provide
`VITE_AUTH0_DOMAIN` and `VITE_AUTH0_CLIENT_ID` in the build environment.

## GitHub App

GitView reads course repositories through a GitHub App, which gives read-only access to exactly the repositories you choose, including private ones. You need one to add a course (the Add Course form checks that the App is installed on the organization).

1. On GitHub go to **Settings > Developer settings > GitHub Apps > New GitHub App**.
2. Give it a name (this becomes the slug in its URL), set any Homepage URL, and **uncheck** "Webhook > Active".
3. Under **Repository permissions** set **Contents: Read-only** (Metadata: Read-only is added automatically). No other permissions are needed.
4. Under "Where can this GitHub App be installed?", choose **Only on this account** if you own the organization; otherwise **Any account**. Click **Create GitHub App**.
5. On the App's page, note the **App ID**, then under **Private keys** click **Generate a private key**. Move the downloaded `.pem` file into `backend/` (`*.pem` is gitignored) and never commit it.
6. In `backend/.env` set `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY_PATH` (for example `./github-app.private-key.pem`) and `GITHUB_APP_SLUG` (the last part of the App's URL, `github.com/apps/<slug>`). Restart the backend.
7. Install the App on your course's GitHub organization (an organization owner must do this; the Add Course form also shows an install link once `GITHUB_APP_SLUG` is set) and give it access to the course repositories.

## First Run

1. Open `http://localhost:5173` and choose **Continue with GitHub**.
2. On the Courses page click **Add Course**. Enter a name, a term, and the GitHub organization name. GitView links the organization's repositories (by default, those whose names start with `team-`; the match pattern is stored per course) and ingests them. This fails with a clear message if the GitHub App is not installed on that organization.
3. Open the course. From here you can:
   - **Sync from GitHub** to link new matching repositories, and **Ingest all** to fetch their commits.
   - **Analyze one repository** to add a single **public** repository by URL.
4. Open a team to see its commit log, members, contribution scores and alerts. Use the branch dropdown in the team header to switch the commit log and project structure between branches.

## Loading Repository Data

- **In the app:** opening a team dashboard fetches every remote branch and indexes new pushes before loading team totals and alerts. If that check fails, the dashboard shows the last indexed activity. GitView records each commit hash once, no matter how many branches contain it. The course page's **Sync from GitHub**, **Ingest all** and **Analyze one repository** controls load repositories as described in [First Run](#first-run).
- **From the command line:** ingest a local clone's git log:

  ```bash
  cd backend
  npm run ingest -- --repo-path /path/to/local/repo [--repo-name <name>]
  ```

Repository mirrors are stored as bare clones in `backend/.repos/` (generated, gitignored).

### Upgrading an existing installation

After pulling changes, rerun `npx prisma db update` from `backend/` if `contract.prisma` changed (see step 5). If you are upgrading from a version without paginated, tagged commit logs, deploy the updated backend first and run `npx tsx src/scripts/backfill-commit-tags.ts` from `backend/` once, then deploy the frontend. The script reconciles existing commit-tag links in batches and can be rerun. There is no schema migration.

## Running Tests

```bash
cd backend && npm test
cd ../frontend && npm test
```

## Common Problems

| Problem | What to check |
| --- | --- |
| `ECONNREFUSED` or database connection failed | Make sure the PostgreSQL container is running and that `DATABASE_URL` in `backend/.env` matches its port and credentials. |
| `prisma db migrate` fails with `relation "public.course" does not exist` | Known issue on an empty database. Use `npx prisma db init` instead (see step 5). |
| Queries fail because the database isn't signed/doesn't match the contract | Run `npx prisma db verify` from `backend/`, then `npx prisma db init` (or `npx prisma db update` for an existing database). |
| Type errors or missing models after editing `contract.prisma` | Run `npm run contract:emit` from `backend/` to regenerate `contract.json` and `contract.d.ts`. |
| Frontend network error / API requests (`/courses`, `/repositories`, ...) fail | Confirm the backend is running on port 3001 (the Vite proxy target). Restart Vite after editing `.env`. |
| Blank page or Auth0 configuration error | Confirm `VITE_AUTH0_DOMAIN` and `VITE_AUTH0_CLIENT_ID` are set in `backend/.env` and that `http://localhost:5173` is in all three Auth0 URL settings. |
| "Couldn't clone that repository" when analyzing | **Analyze one repository** only accepts public GitHub repositories, and `git` must be installed and on your `PATH`. Private repositories load through the GitHub App (see [GitHub App](#github-app)). |
| "The GitHub App is not configured" or "Could not read the GitHub App private key" | Set `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY_PATH` in `backend/.env`, check the key file exists at that path, and restart the backend. |
| Add Course says the App is not installed on the organization | Install the GitHub App on that organization (an owner must do this) and grant it the course repositories, then try again. |
| Login button does nothing useful or Auth0 reports the connection is disabled | Enable the **GitHub** social connection for your Auth0 application (see [Authentication](#authentication)). |
| `npm run dev` fails | Confirm dependencies were installed in the correct directory (`backend` and `frontend`). |

## Development Notes

- Make data model changes in [`backend/src/prisma/contract.prisma`](backend/src/prisma/contract.prisma), then run `npm run contract:emit` from `backend/`.
- Commit the regenerated `contract.json` and `contract.d.ts` along with the contract change.
- Keep database credentials and other secrets out of source control.
- AWS deployment is not required for local development.
