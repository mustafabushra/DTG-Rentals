# Development

[← README](../README.md)

## Setup

```bash
npm ci
cp .env.example .env.local
npm run web
```

Use a Firebase project of your own for development. Do not point a local build at production data.

## Conventions

- Business rules go in `domain/services/` with a test beside them. Screens should not contain calculations that matter for money.
- Dates can be missing in older data: guard every `.split`, `.slice` or `.localeCompare` on a date with `(x ?? '')`.
- File contents never go inside an attachment record. Use `saveChunks` and store only `chunks` on the record.
- PDFs on the web are rendered with `components/features/PdfPages.tsx` (pdf.js in `public/pdfjs/`), not an iframe.
- In `components/ai/AiOrb.tsx`, every hook must be declared above the early `return null` (around the authentication check). A hook below it crashes the whole app on start.
- Errors from users' devices are logged to `orgs/{org}/errorLogs`. Read them before guessing.
- The iPhone layout rules in `CLAUDE.md` are deliberate; read them before touching `app/+html.tsx`, `WebBottomBar`, `WebSidebar` or the assistant overlay.

## iPhone widget

The Scriptable widget source is `widget/DTG-Widget.js`. After editing it, run:

```bash
python3 widget/build.py   # builds public/widget/DTG.scriptable
```

The install page is served at `/widget/`.

## Useful scripts

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run verify` | Both of the above |
| `npm run test:rules` | Rules tests on the Firestore emulator |
| `npm run build` | Static web export to `dist/` |

Root-level `.mjs` files (`set-admin.mjs`, `add-app-update.mjs`, `update-properties-cities.mjs`) are one-off maintenance scripts, not part of the app. Read them before running; they act on the real project.
