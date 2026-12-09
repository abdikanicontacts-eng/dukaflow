# DukaFlow — Business Management, POS & Inventory Platform

**Tagline:** *Track. Sell. Grow.*  
**Founder:** Abdikani Mohamed Abdille

DukaFlow is a full-stack, multilingual, multi-currency Business Management System (BMS), Point of Sale (POS), inventory controller, customer credit/debt ledger, supplier & purchase tracker, expense manager, and financial analytics platform built for retail shops, supermarkets, pharmacies, hardware stores, wholesale traders, and service businesses.

---

## Core Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Recharts, `lucide-react`, `@zxing/browser` (camera barcode scanner), `jsbarcode`, `qrcode`, `jspdf` (PDF receipts & financial statements), and `xlsx` (Excel & CSV exports).
- **PWA & Offline Sync:** `vite-plugin-pwa` with Workbox precaching/runtime caching plus an IndexedDB mutation queue (`dukaflow_offline_v1`) that queues offline POS sales and expenses and synchronizes them idempotently via `POST /api/businesses/:businessId/sync` when connectivity returns.
- **Backend & Database:** Express (`server.ts`) backed by Node 22's built-in `node:sqlite` (`DatabaseSync` with WAL mode, foreign keys enforced, and `BEGIN IMMEDIATE` ACID transactions) stored in `./data/dukaflow.db`.
- **PostgreSQL / Supabase Migration Reference:** `/database/migrations/002_postgres_supabase_reference.sql` provides the equivalent normalized PostgreSQL schema with Row-Level Security (RLS) policies for hosted cloud deployments.
- **Multilingual & RTL Engine:** 30 languages (`en`, `so`, `sw`, `ar`, `fr`, `es`, `pt`, `de`, `zh-CN`, `zh-TW`, `hi`, `ur`, `tr`, `id`, `ms`, `am`, `om`, `ha`, `yo`, `ig`, `zu`, `rw`, `lg`, `it`, `nl`, `ja`, `ko`, `bn`, `fa`, `ru`) with automatic `<html dir="rtl" | "ltr">` switching for Arabic, Urdu, and Persian.
- **Multi-Currency:** 15 configured currencies (`KES`, `USD`, `EUR`, `GBP`, `SOS`, `TZS`, `UGX`, `ETB`, `RWF`, `NGN`, `GHS`, `ZAR`, `AED`, `SAR`, `INR`) with configurable decimal precision and POS foreign-currency conversion.

---

## Local Setup & Development

### Prerequisites
- Node.js 22+
- npm 10+

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables
Copy `.env.example` to `.env` if running outside AI Studio:
```env
PORT=3000
DB_PATH="./data/dukaflow.db"
APP_URL="http://localhost:3000"
# Optional: set a strong secret for signing session tokens across restarts
SESSION_SECRET=""
# Optional: set to lock down /admin login without first-run claim
PLATFORM_ADMIN_PASSCODE=""
```

### 3. Start Development Server
Runs Express API routes and Vite SPA middleware on port `3000`:
```bash
npm run dev
```

### 4. Run Automated Tests & Type Checking
```bash
npm test
npm run lint
```

### 5. Production Build & Start
```bash
npm run build
npm start
```

---

## Security & Accounting Integrity

- **Password & Session Security:** Passwords hashed with Node `crypto.scryptSync` + per-user random salt and compared with `crypto.timingSafeEqual`. Sessions use HMAC-SHA256 tokens delivered via `HttpOnly` cookies (with CSRF origin/header verification) and in-memory `Authorization: Bearer` headers—never stored in `localStorage`.
- **Multi-Tenant & Role Isolation:** Every business API endpoint validates authenticated membership in `business_members` and enforces role permissions (`owner`, `manager`, `cashier`, `inventory_manager`, `accountant`) server-side.
- **ACID POS Checkout & Idempotency:** All checkout totals, taxes (inclusive or exclusive), discounts, COGS, stock deductions, and customer credit balances are computed server-side inside `BEGIN IMMEDIATE` transactions with `clientMutationId` duplicate protection.
- **Verified Electronic Payments & Subscriptions:** Mobile money (M-Pesa / EVC Plus / Zaad / MTN MoMo / Airtel Money), card, and bank transfers require explicit confirmation mode (`provider_callback` or `manual_verified`) and transaction reference codes. Paid subscription upgrades enter `pending_verification` until verified.
- **Isolated Platform Administration:** Accessible only at `/admin` via `PLATFORM_ADMIN_PASSCODE` or a one-time bootstrap claim when unset, completely separated from standard business accounts.

---

## Payment Provider Configuration

To connect live mobile money or card webhooks (e.g., Safaricom M-Pesa Daraja, Stripe, PayPal, MTN MoMo):
1. Configure public merchant identifiers (Paybill/Till number, merchant ID, currency) per business in **Settings → Payment Integrations**.
2. Store provider API secrets in server environment variables (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `STRIPE_SECRET_KEY`, etc.) and wire provider callback verification endpoints to mark `payments.verification_mode = 'provider_callback'`.
