# Hamro Bachat — Cooperative Finance Management System

Multi-tenant, role-based community savings (*Bachat Kosh*) and loan management platform built with **Next.js 16 (App Router)**, **React 19**, **MongoDB + Mongoose 9**, **NextAuth**, **TanStack Query**, **Tailwind CSS v4**, and **Cloudinary**.

## Key Features
- **Multi-Tenant Role Security**: Strict organization isolation for Developers, Primary Admins, Secondary Admins, Loan Approvers, and Members/Guardians.
- **Unified Financial Engine (`lib/domain/`)**:
  - Strict Nepal Time (`UTC+05:45`) Bikram Sambat (BS) / AD calendar conversions.
  - Flat `1 × lateFee` monthly deposit policy shared across UI and backend.
  - Verified-only daily loan interest, penalty, renewal, and settlement allocation engine.
  - O(1) monthly Bank Ledger reads with event-driven incremental reconciliation and ACID MongoDB transactions.
- **Fast Client-Cached Architecture**: Parallel `GET /api/v1/*` APIs + TanStack Query caching + hover prefetching + lazy on-demand receipt proof loading + dynamic PDF/Excel imports.
- **Accessible Light & Dark UI**: Clean high-contrast Light default with instant Dark mode toggle and responsive desktop/mobile layouts for all roles.

## Environment Variables
Copy `.env.example` to `.env` and configure:
- `MONGO_URL` — MongoDB Atlas URI (**use a staging clone for local development!**)
- `NEXTAUTH_URL` & `NEXTAUTH_SECRET`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## Scripts
```bash
npm run dev                  # Start local dev server
npm test                     # Run financial domain unit tests (Vitest)
npm run lint                 # Run ESLint
npm run build                # Production Next.js build
npm run audit:integrity      # Read-only MongoDB financial integrity audit
npm run migrate:cloudinary   # Dry-run preview of legacy public/uploads -> Cloudinary migration
```
