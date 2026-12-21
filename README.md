# LADYBUG Bags Store

LADYBUG Bags Store is a multi-location retail POS workspace built with React, TypeScript, Vite and Supabase.

## Current release status

This branch is the development release. It is **not yet a verified fresh-install package**.

The repository currently contains six feature migrations under `supabase/migrations/` for staff payroll, stock transfers, sale attribution, daily cash closing, staff expense claims and attendance. These migrations depend on core tables and functions (including companies, company_members, branches, products, branch_inventory and sales) that are **not defined in this repository's migration folder**.

Do not apply these six migrations to an empty Supabase project and expect the application to work. A complete baseline schema and first-owner onboarding migration must be prepared and tested first. Do not reset or delete a Supabase project as part of setup.

## Features in the current development branch

- Product, category, inventory, sales and customer management
- Suppliers and purchases, including allocated import/landed-cost charges
- Branch stock transfers using the `pos_transfer_stock` database function
- Expenses and staff expense claims
- Staff earnings ledger and attendance
- Reports with branch-level comparisons and staff sales attribution
- Company profile, staff permissions and business management

Some features require their matching database migrations and existing core database schema. A visible screen does not by itself mean its database workflow has been deployed or tested.

## Required services

- GitHub repository: `worldbestpos/vitejs-vite-nljmgbqf`
- Supabase project for authentication and database
- Vercel (or another static hosting provider) for the Vite frontend

## Local development

Use Node.js 22.12+ (or a compatible current Node.js release).

1. Clone the repository and switch to `ladybug-bags-store-redesign`.
2. Install dependencies: `npm ci`.
3. Copy `.env.example` to `.env.local`.
4. Set the Supabase project URL and public anon/publishable key in `.env.local`.
5. Start the app: `npm run dev`.
6. Check production compilation: `npm run build`.

Never put a Supabase service-role key in a Vite variable or browser code. Only the public anon/publishable key belongs in `VITE_SUPABASE_ANON_KEY`; database access must be protected by RLS policies.

## Environment variables

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

Vercel must receive the same two variables in the project's Environment Variables settings for each deployment environment. Redeploy after changing them.

## Database installation — important

A clean installation still needs a complete, ordered baseline schema. At present, this repository only contains add-on feature migrations and does not contain the core schema or initial owner/branch setup. Therefore:

1. Create or select the intended Supabase project.
2. Do not run destructive reset commands.
3. First create and verify a baseline migration for the core application tables, RPCs, indexes, grants and RLS policies.
4. Then apply the six feature migrations in filename order.
5. Create the owner account and company, then create the warehouse and two retail branches:
   - Warehouse — Nepal
   - Ranjana Complex, New Road
   - STC 85/86 Complex, New Road Main Gate
6. Assign branch access and permissions to each staff account.
7. Test a purchase, stock transfer, sale, expense, payroll entry and report before using real transactions.

The baseline migration must be based on the actual application schema and must be reviewed before it is run. Do not guess table definitions or apply the feature migrations to an empty database.

## Deployment

The GitHub Actions workflow runs the TypeScript/Vite production build on pushes to this development branch and on pull requests targeting `main`. A passing build confirms compilation only; it does not prove that Supabase tables, RLS, RPCs, credentials or real business workflows are working.

Deploy the development branch to a Vercel preview first. Keep `main` and the production deployment unchanged until the database and end-to-end checks pass.

## Support checklist before live use

- [ ] Baseline database migration created and reviewed
- [ ] All feature migrations applied successfully
- [ ] Owner account and company setup verified
- [ ] Warehouse and both New Road shops created
- [ ] Staff permissions and branch restrictions tested
- [ ] Purchase landed cost and stock transfer calculations checked
- [ ] Sale, cash closing, expense and payroll flows tested
- [ ] Reports reconciled against test transactions
- [ ] Mobile and desktop layouts checked
- [ ] Production environment variables verified

## LADYBUG Bags Store owner workflow

The owner workspace uses one central warehouse and two retail locations. It includes China-import landed-cost capture, atomic stock transfers, shop-level sales and expenses, payroll/advances, staff expense claims, owner personal finance, due reminders, realtime activity alerts, and JSON daily/full business backups.

The owner backup restores by merging records for the same business ID. It does not delete current rows and does not contain authentication passwords or uploaded media. Keep separate backups of authentication configuration and media storage.

Before production release, run `npm ci`, `npm run build`, and `npm run lint`, then test the warehouse/shop transfer flows and staff permissions with real test accounts.
