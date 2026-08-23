# Data Ghost Web

The Next.js interface for Data Ghost provides a single analytics workspace for dataset setup, optional context, natural-language questions, clarifications, and inspectable results.

## Current Experience

- Upload and inspect a CSV dataset
- Add PDF, TXT, or Markdown context documents
- Ask typed or transcribed questions
- Resolve backend clarification prompts
- Review explanations, drivers, charts, confidence, diagnostics, cost, and generated SQL
- Install the workspace as a PWA and use an explicit offline state

The API is maintained in [data-ghost-api](https://github.com/clash402/data-ghost-api).

## Local Development

```bash
npm install
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 npm run dev
```

Open `http://localhost:3000`.

## Environment

- `NEXT_PUBLIC_API_BASE_URL` selects the backend in development.
- In production, a missing or localhost URL falls back to `https://data-ghost-api.fly.dev`.
- `NEXT_PUBLIC_USE_LOCAL_API_IN_PROD=true` forces localhost for local production-mode testing.

The API currently represents an absent dataset as a successful `dataset_uploaded: false` response. Client schemas and tests should treat that as the canonical empty state.

## Quality Checks

```bash
npm run format
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

Unit, integration, and Playwright coverage exercise the API client, workspace flow, chart adaptation, results, and SQL inspection.
