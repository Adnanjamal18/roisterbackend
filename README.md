# Roister — Lead List Qualification Pipeline

An automated B2B lead qualification and data-cleaning web application built with **Next.js**, **Express (TypeScript + Dependency Injection)**, **Prisma**, **Neon PostgreSQL**, and **Groq / Grok / OpenAI-compatible LLMs**.

---

## Architecture Overview

The project is split into a clean **Next.js Frontend** (`frontend/`) and an **Express Dependency-Injected Backend** (`backend/`):

```
backend/src/
├── config/          # Environment & LLM provider auto-detection (Groq / xAI Grok / OpenAI)
├── db/              # Prisma client singleton (Neon PostgreSQL)
├── di/              # Dependency Injection container wiring all layers
├── repositories/    # Data access layer (CampaignRepository, LeadRepository)
├── services/        # Business logic (ParsingService, LlmService, QualificationService, CampaignService)
├── controllers/     # HTTP request/response handlers (CampaignController)
├── routes/          # Express route definitions + Multer file uploads
└── utils/           # Deterministic post-fit data hygiene & name cleaning
```

### How It Handles Large Datasets (Thousands of Leads)
1. **Deterministic Filtering First:** Blank, malformed, and duplicate emails are filtered out in memory *before* any database writes or LLM API calls.
2. **Company & Title Deduplication (Cost & Speed Optimization):** Instead of calling the LLM once per lead row, pending leads are grouped by unique company domain/name and unique job title. A 10,000-row CSV with 1,500 companies only makes ~1,500 company evaluations.
3. **Batched LLM Calls with Exponential Backoff:** Unique companies (15 per batch) and titles (25 per batch) are evaluated in structured JSON batches with automatic retry backoff on rate limits.
4. **Chunked Database Inserts & Indexed Queries:** Leads are inserted in 500-row chunks and queried with composite PostgreSQL indexes (`campaignId`, `companyFit`, `titleFit`, `finalQualified`) for fast pagination.
5. **Pause / Resume & Crash Recovery:** Progress is persisted to Neon after every batch. If a job is paused or interrupted, resuming picks up from the remaining `pending` leads without re-scoring completed batches.

---

## Environment Variables

Copy the example env files and fill in your credentials:

- `backend/.env.example` → `backend/.env`
  - `PORT` (default `4000`)
  - `DATABASE_URL` (Neon PostgreSQL connection string)
  - `LLM_API_KEY` (Groq `gsk_...`, xAI Grok `xai-...`, or OpenAI `sk-...`)
  - `LLM_BASE_URL` (e.g. `https://api.groq.com/openai/v1` or `https://api.x.ai/v1`)
  - `LLM_MODEL` (e.g. `llama-3.3-70b-versatile` or `grok-3-mini`)
  - `CORS_ORIGIN` (`http://localhost:3000` locally, or your deployed frontend URL)
- `frontend/.env.example` → `frontend/.env.local`
  - `NEXT_PUBLIC_API_URL` (`http://localhost:4000` locally, or your deployed backend URL)

---

## Running Locally

### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
# Edit .env with your DATABASE_URL and LLM_API_KEY
npx prisma generate
npx prisma db push
npm run dev
```
The API will run at `http://localhost:4000`.

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```
Open `http://localhost:3000` in your browser.

