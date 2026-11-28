# Rodas Smart Sales Management

## Project structure

- `frontend/` - React and Vite user interface
- `backend/` - Supabase Edge Functions
- `database/` - versioned SQL migrations
- `docs/` - setup and deployment documentation

## Run the frontend

```powershell
cd frontend
npm install
npm run dev
```

## Build the frontend

```powershell
cd frontend
npm run build
```

## Database and backend

- Apply missing files in `database/migrations/` to the same Supabase project in
  filename order. Do not delete existing profiles or users.
- Deploy `backend/supabase/functions/team-members/` to that project.
- For Add User/Auth trigger errors, apply
  `202611270001_staff_invitation_trigger_lockdown.sql` and redeploy the function.
  Full setup and troubleshooting steps are in `docs/SUPABASE_SETUP.md`.
