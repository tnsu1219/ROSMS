# Backend

The backend is a Supabase Edge Function project; it is not a separate Render web
service. Supabase runs the function and provides its database and authentication.

## Team management function

The function is at [supabase/functions/team-members/index.ts](supabase/functions/team-members/index.ts).

### One-time setup

1. In the Supabase dashboard, open **Project Settings → API** and note the project
   reference, Project URL, publishable key, and service-role key. Keep the
   service-role key private.
2. Apply all SQL migrations in `../database/migrations/` in filename order to
   this same Supabase project. See `../docs/SUPABASE_SETUP.md`.
3. From the repository's `backend` directory, authenticate and link the CLI:

```powershell
cd backend
npx supabase@latest login
npx supabase@latest link --project-ref YOUR_PROJECT_REF
```

### Deploy or update the function

Set the service-role key as a Supabase Edge Function secret, then deploy:

```powershell
npx supabase@latest secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
npx supabase@latest functions deploy team-members
```

The CLI supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the function. The
function uses the service-role key only on the server. Its `verify_jwt = false`
setting is intentional: it permits CORS preflight requests, while the function
validates each caller's bearer token and administrator role for team-management
actions. Public customer signup creates an email-confirmed customer account.
The pre-login `confirm-login` action confirms only Auth users linked to an
existing staff profile or customer record; passwords are still required to
sign in.

## Deploy the frontend on Render

The frontend is a static Vite site. If Render's **Root Directory** is the
repository root, use:

- **Build command:** `npm install --prefix frontend && npm run build --prefix frontend`
- **Publish directory:** `frontend/dist`

If Render's **Root Directory** is `frontend`, use `npm install && npm run build`
and publish `dist`.

Add these environment variables to the Render static site, using values from
the same Supabase project:

```text
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

After changing them, save and trigger a fresh deploy. Vite embeds `VITE_`
variables when it builds, so restarting an already-built site is not enough.
Never put the service-role key in Render frontend settings, `frontend/.env.local`,
or any `VITE_` variable.
