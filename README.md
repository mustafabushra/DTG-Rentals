<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/logo-on-dark.png">
    <img src="docs/images/brand/logo-on-light.png" alt="DTG Rentals — Property Management" width="460">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/mustafabushra/DTG-Rentals/actions/workflows/deploy.yml"><img src="https://github.com/mustafabushra/DTG-Rentals/actions/workflows/deploy.yml/badge.svg?branch=production" alt="Build and deploy"></a>
  <img src="https://img.shields.io/badge/Expo_SDK-54-1B4F72?logo=expo&logoColor=white" alt="Expo SDK 54">
  <img src="https://img.shields.io/badge/React_Native-0.81-1B4F72?logo=react&logoColor=white" alt="React Native 0.81">
  <img src="https://img.shields.io/badge/TypeScript-5-1B4F72?logo=typescript&logoColor=white" alt="TypeScript 5">
  <img src="https://img.shields.io/badge/Firebase-Auth_%7C_Firestore_%7C_Hosting-1B4F72?logo=firebase&logoColor=white" alt="Firebase">
  <img src="https://img.shields.io/badge/UI-Arabic_RTL-1B4F72" alt="Arabic RTL">
</p>

<p align="center"><b>A bilingual-ready, Arabic-first property management platform for a family real-estate portfolio spread across Saudi Arabia, the UAE and Egypt.</b></p>

<p align="center">
  <a href="README.ar.md">العربية</a> ·
  <a href="#key-features">Features</a> ·
  <a href="#architecture-overview">Architecture</a> ·
  <a href="#ai-assistant--sanad">Sanad AI</a> ·
  <a href="#security-model">Security</a> ·
  <a href="#installation">Install</a> ·
  <a href="docs/">Docs</a>
</p>

---

## Project Overview

**DTG Rentals** is the in-house property management system of Dahran Trading Group. It tracks properties, units, title deeds, tenants, lease contracts, rent installments, post-dated cheques, deposits, maintenance, expenses and vouchers, and it gives each property owner a read-scoped view of their own assets.

It is a single TypeScript codebase built with **Expo / React Native**. The production target today is the **web build** (installed as a PWA on iPhone and Android), served from **Firebase Hosting**, with **Firebase Authentication** and **Cloud Firestore** as the backend. The Expo project is also configured for native Android/iOS builds through EAS.

The interface is Arabic and right-to-left throughout. Amounts are kept in each property's own currency (SAR, AED, EGP) and converted to SAR where totals are shown.

## The Problem It Solves

The portfolio belongs to a family: some assets are held by heirs in shared title deeds, some are registered under one person while the rent goes to another, and the units sit in three countries with three currencies and different payment habits (monthly transfers in Jeddah, post-dated cheques in Dubai and Sharjah). Before this system, that information lived in spreadsheets, WhatsApp threads and bank statements.

DTG Rentals puts it in one place with:

- one record per unit, with its deed, current contract, installment schedule and history;
- a clear split between the **legal owner** of a property and the **beneficiary** who receives a unit's rent;
- owner accounts that only ever see their own data, enforced by Firestore Security Rules, not just by the UI;
- a rule that a payment counts as collected only when it is recorded as paid, which is reconciled against the bank statement;
- a voice assistant (Sanad) that answers questions about the data without changing it.

## Key Features

| Area | What exists in the code |
|---|---|
| Properties and units | Properties, units, cities, single/multi-unit structures, unit history, bulk property import, photos |
| Title deeds | Deed records with owners and shares, deed import from images |
| Tenants | Tenant profiles, tenant statements, tenant transfer between units |
| Contracts | Create/edit contracts, installment schedules, renewals, archive, contract scan from a photo (Gemini, admin only) |
| Payments | Installments, record payment, payment log, overdue detection, collections view |
| Cheques | Post-dated cheque tracking (received, deposited, returned) |
| Deposits | Security deposits, including deposits handed from an outgoing to an incoming tenant |
| Bookings | Short-stay bookings, with income counted only for occupied nights |
| Finance | Property and office expenses, receipt and payment vouchers, payment requests with approval, owner statements, ledger |
| Maintenance | Requests with status and priority |
| Reports | Financial reports with period and single-month filters, per-country totals, currency conversion to SAR |
| Assistant | Sanad: instant answers computed on device, Gemini text chat, Gemini Live voice conversation, read-only page navigation |
| Notifications | Web Push to installed PWAs, sent twice daily by a scheduled GitHub Actions job; in-app notifications |
| Calendar | In-app calendar; optional Google Calendar sync for the signed-in user |
| Backup | Full JSON export, validated import with diff preview and auto-repair |
| Administration | Users and invite codes, roles, audit log, error log, system settings, assistant settings and usage limits |
| Widget | iPhone home-screen widget built with Scriptable (`widget/`) |

Server-side Cloud Functions exist in `functions/src` but are **not deployed** (see [Firebase Architecture](#firebase-architecture)).

## Screenshots

No screenshots are committed yet: every screen of the live system shows real tenants, owners and amounts. A list of the screens to capture with demo data is in [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md).

## Architecture Overview

```mermaid
flowchart LR
    subgraph Client["Expo app (web build / PWA)"]
      UI["Screens<br/>app/ (expo-router)"]
      CTX["State<br/>context/AppProvider"]
      DOM["Domain services<br/>domain/services"]
      AI["Sanad<br/>components/ai + lib/aiEngine"]
      SW["Service worker<br/>public/sw.js"]
    end
    subgraph Firebase
      AUTH["Firebase Auth"]
      FS[("Cloud Firestore<br/>orgs/{orgId}/…")]
      HOST["Firebase Hosting<br/>staging + production"]
    end
    subgraph Google["Google AI"]
      GEM["Gemini API<br/>text + vision"]
      LIVE["Gemini Live<br/>WebSocket audio"]
    end
    GHA["GitHub Actions<br/>CI/CD + daily push job"]

    UI --> CTX --> DOM
    CTX <--> FS
    UI --> AUTH
    AI --> GEM
    AI --> LIVE
    GHA -->|deploy| HOST
    GHA -->|rules deploy| FS
    GHA -->|reads due items, sends Web Push| SW
    HOST --> UI
```

Business rules live in plain TypeScript services under `domain/services` (for example `RenewalService`, `ChequeService`, `OwnerStatementService`), which are unit tested without React or Firebase. Screens read from a single app context that subscribes to the organization's Firestore collections.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## System Components

| Path | Role |
|---|---|
| `app/` | Screens and routes (expo-router, file-based). `(tabs)/` holds the main tabs. |
| `components/` | UI by area: `ai/`, `contracts/`, `cheques/`, `finance/`, `units/`, `owners/`, `navigation/`, `ui/` |
| `context/` | `AppProvider` (data, auth, roles), `FinanceProvider`, `RequestsProvider` |
| `domain/` | `models.ts` and pure business services with their tests |
| `lib/` | Firebase access, auth, backup builder/validator, file chunks, push, Sanad engine, Gemini Live client, voice |
| `hooks/` | Screen size, theme, cheques, error logs, notifications, PWA install |
| `functions/` | Cloud Functions source (not deployed) |
| `rules-tests/` | Firestore Security Rules tests run on the emulator |
| `scripts/` | `push-daily.ts` (Web Push job), Sanad voice tooling |
| `public/` | PWA manifest, service worker, pdf.js, Sanad audio clips, widget download |
| `widget/` | Scriptable source for the iPhone widget |

## Technology Stack

| Layer | Technology |
|---|---|
| App | Expo SDK 54, React Native 0.81, React 19, expo-router 6, react-native-web |
| Language | TypeScript 5 |
| Backend | Firebase Authentication, Cloud Firestore, Firebase Hosting |
| AI | Google Gemini API (text, vision), Gemini Live (bidirectional audio over WebSocket) |
| Notifications | Web Push (VAPID) via `web-push`, sent from GitHub Actions |
| Tests | Vitest (unit), `@firebase/rules-unit-testing` + Firestore emulator (rules) |
| CI/CD | GitHub Actions → Firebase Hosting (staging and production) |
| Native builds | EAS Build profiles in `eas.json` |

## User Roles and Permissions

| Role | Stored values | Can do |
|---|---|---|
| Admin | `admin`, `مدير عام`, `مدير النظام` | Everything in the organization, including users, settings and the assistant key |
| Manager | `manager`, `مدير` | Read and write operational data; cannot read the assistant secret |
| Owner | `owner`, `مالك` | Read and write only records stamped with their `ownerId`; sees only tenants of their units |
| Viewer | `viewer`, `مشاهد` | Read-only |

A single platform super-admin (one fixed Firebase UID in the rules) can act across organizations for support. Accounts can be deactivated; an inactive account fails every rule. Full matrix: [docs/USER_ROLES.md](docs/USER_ROLES.md).

## Authentication and Organization Isolation

- Sign-in with email/password or Google (Firebase Auth).
- New users join with an **invite code** that fixes their organization, role and (for owners) linked owner record. The rules check the code before the user document is created.
- All business data lives under `orgs/{orgId}/…`. Every rule checks that the caller's `users/{uid}.orgId` matches the path.

```mermaid
sequenceDiagram
    participant U as User
    participant A as Firebase Auth
    participant App as App
    participant F as Firestore rules
    U->>A: Sign in (email or Google)
    A-->>App: uid + ID token
    App->>F: read users/{uid}
    alt first sign-in with invite code
      App->>F: create users/{uid} {orgId, role, ownerId, inviteCode}
      F-->>App: allowed only if inviteCodes/{code} is pending and matches
    end
    App->>F: subscribe orgs/{orgId}/*
    F-->>App: only documents this role and ownerId may read
```

## AI Assistant — Sanad

Sanad (سند) is a read-only assistant. It can answer questions and open screens; it cannot create, edit or delete anything.

How a question is answered, cheapest first:

1. **Instant answers** (`domain/services/InstantAnswers.ts`): common questions (overdue tenants, what was collected this month or last month, upcoming cheques, vacant units, renewals) are computed from local data with no network call. A typo-tolerant vocabulary maps spoken Arabic variants to intents.
2. **Answer memory** (`lib/aiMemory.ts`): a repeated question over unchanged data reuses the stored answer.
3. **Gemini** (`lib/aiEngine.ts`): anything else goes to the Gemini API with a compact data context.

Every question, its source (instant, cache, AI, live) and the user's "wrong answer" feedback are logged so the admin page *أسئلة سند* shows what people ask, what Sanad could not answer and what was marked wrong.

The Gemini key is not in the app bundle. It is stored in `orgs/{orgId}/settings/assistant`, which only admins can read; managers, owners and viewers use the assistant through features that do not expose it. Details and limits: [docs/SANAD_ASSISTANT.md](docs/SANAD_ASSISTANT.md).

## Voice Interaction Architecture

```mermaid
flowchart LR
    MIC["Microphone<br/>16 kHz PCM"] -->|WebSocket| LIVE["Gemini Live<br/>BidiGenerateContent"]
    LIVE -->|24 kHz PCM| SPK["Speaker<br/>AudioContext"]
    LIVE -->|tool call| T{"Tools"}
    T -->|show_details| CARD["Card on screen<br/>tappable rows"]
    T -->|open_screen / open_item| NAV["Router<br/>permission-checked"]
    LIVE -->|transcripts| GUARD["Language guard<br/>Arabic by default"]
```

- Half duplex: the mic is not streamed while Sanad speaks; a mute button stops the track itself.
- Tool calls are limited to reading data and opening pages the current role may open. Admin pages are never opened for other roles.
- A screen wake lock keeps the phone awake during a voice session.
- If Gemini Live is unavailable, a fallback records the turn, transcribes it, answers through the same pipeline and plays recorded clips or Gemini TTS.

## Property and Unit Management

Properties belong to an owner and contain units. A unit may carry its own `ownerId` (the beneficiary of its rent) that differs from the property's owner. Unit pages show the current contract, installment schedule, deposits, deed, photos and attachments, and a history timeline. Attachments and full-size images are stored as chunks in `fileChunks` rather than inside the attachment record, to keep the initial load small.

## Rental Contracts and Renewals

Contracts generate an installment schedule (`ContractScheduleService`). Renewals, archive and tenant transfer have their own services and screens. A contract can be pre-filled from a photo; every extracted field is editable and fields that need review are flagged before saving.

## Payments and Financial Management

- Installments move between `pending`, `paid` and `overdue`.
- Post-dated cheques have their own lifecycle in `ChequeService`.
- Expenses are per property or per office; vouchers (receipt/payment) are numbered and can be cancelled, not deleted.
- Payment requests: staff request, an admin approves; approval records the expense and issues the voucher.
- Owner statements and the ledger aggregate by owner and currency.

```mermaid
flowchart TD
    C[Contract created] --> S[Installment schedule]
    S --> D{Due date passed?}
    D -- no --> P[pending]
    D -- yes, unpaid --> O[overdue]
    P --> R[Payment recorded]
    O --> R
    R --> PAID[paid → counted as collected]
    PAID --> ST[Owner statement / reports]
```

## Maintenance Management

Maintenance requests carry a unit, priority (`urgent` to `low`), status (`new`, `in_progress`, `completed`, `cancelled`) and an optional cost. Expenses can reference a maintenance request (`maintenanceId`).

## Reports and Analytics

Financial reports cover a chosen period or a single month, split per country, with amounts converted to SAR. The dashboard shows expected monthly income, occupancy, the month's collection progress and an "needs your attention" list.

## Notifications and Calendar

- **Web Push:** an installed PWA can subscribe (iOS 16.4+ requires the app to be added to the Home Screen). `scripts/push-daily.ts` runs on GitHub Actions twice a day, reads due cheques, overdue payments, handover forms and expiring contracts, and sends each subscriber only what concerns them. Owners receive only items for their own units.
- **Calendar:** in-app calendar of payments and contract dates. Google Calendar sync is available per user through Google sign-in.

## Backup and Restore

The backup screen exports the organization's data as one JSON file (`exportedAt`, `version`, `data`). Import validates the file, repairs known issues, shows a diff and asks for confirmation before writing. Only full backup files are accepted. See `lib/backupBuilder.ts`, `lib/backupValidator.ts` and `domain/services/RestorePlanner.ts`.

## Firebase Architecture

| Service | Use |
|---|---|
| Authentication | Email/password and Google sign-in |
| Firestore | All data under `orgs/{orgId}`; `users`, `inviteCodes`, `appUpdates` at the root |
| Hosting | Two sites: staging (from `main`) and production (from `production`) |
| Storage | Not used. `storage.rules` deny all access on purpose |
| Cloud Functions | Source in `functions/src` (scheduled checks, receipt numbers, contract extraction). **Not deployed:** the project is on the Spark plan |

See [docs/FIREBASE.md](docs/FIREBASE.md).

## Security Model

- Authorization is enforced in `firestore.rules` and covered by emulator tests in `rules-tests/`, which run in CI before rules are deployed.
- Organization isolation by `orgId`; owner isolation by `ownerId` and owner stamps.
- Protected collections (`auditLogs`, `managedUsers`, `errorLogs`, `aiChats`, `pushSubs`, `pushOutbox`) have their own narrower rules.
- The assistant key document is readable by admins only.
- Firebase web configuration values in the client are public identifiers, not secrets; they must be protected with API key restrictions and, ideally, App Check.

See [docs/SECURITY.md](docs/SECURITY.md).

## Project Structure

```text
DTG-Rentals/
├── app/                 # screens (expo-router)
│   └── (tabs)/          # home, properties, contracts, owners, more
├── components/          # UI by feature
├── context/             # app, finance and requests providers
├── domain/
│   ├── models.ts        # data model
│   └── services/        # business logic + tests
├── lib/                 # Firebase, auth, backup, push, AI, voice
├── hooks/
├── functions/           # Cloud Functions (not deployed)
├── rules-tests/         # Firestore rules tests
├── scripts/             # daily push job, voice tooling
├── public/              # PWA files, service worker, pdf.js, audio
├── widget/              # iPhone Scriptable widget
├── firestore.rules
├── storage.rules
├── firebase.json
├── app.json / eas.json
└── .github/workflows/   # deploy.yml, push-daily.yml
```

## Installation

Requirements: Node.js 20 (the version CI uses), npm, and a Firebase project of your own for development.

```bash
git clone https://github.com/mustafabushra/DTG-Rentals.git
cd DTG-Rentals
npm ci
cp .env.example .env.local   # then fill in your Firebase web config
```

## Environment Configuration

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_FIREBASE_API_KEY` | Firebase web API key |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth domain |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | Project ID |
| `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage bucket |
| `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Sender ID |
| `EXPO_PUBLIC_FIREBASE_APP_ID` | App ID |
| `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | Google OAuth client for sign-in and Calendar |

`EXPO_PUBLIC_*` values are compiled into the client bundle and are visible to anyone who opens the site. Never put a secret in them. The Gemini key is entered in the app (Assistant settings) and stored in Firestore.

## Running the Application

```bash
npm run web        # Expo dev server for the web
npm start          # Expo dev server (scan with Expo Go / dev client)
```

## Web Build and Deployment

```bash
npm run build      # expo export --platform web → dist/
```

CI (`.github/workflows/deploy.yml`) on every push:

```mermaid
flowchart LR
    PUSH["push to main / production"] --> B["Build<br/>typecheck · tests · export"]
    PUSH --> RT["Rules tests<br/>Firestore emulator"]
    B --> STG["main → staging site"]
    B --> PRD["production → production site"]
    RT --> RD["production → deploy firestore.rules"]
```

## Android and iOS Builds

`eas.json` defines `development`, `preview` (Android APK) and `production` profiles. Native builds are configured but are not part of the current release process; the app is delivered as a PWA. The `submit` section still contains placeholders and must be filled before any store submission.

## Testing and Verification

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run verify      # both
npm run test:rules  # rules tests on the Firestore emulator (needs firebase-tools)
```

At the time of writing, `npm test` runs 37 test files with 561 tests, all passing, and `npm run typecheck` reports no errors. See [docs/TESTING.md](docs/TESTING.md).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Blank page or old version after a deploy | The service worker is serving a cached build. Close the app fully and open it twice. |
| No push notification on iPhone | The app must be added to the Home Screen and opened from its icon (iOS 16.4+). |
| Sanad does not answer by voice | No assistant key set, or the key's daily quota is used up; check Assistant settings. Also check the phone's silent switch. |
| "حدث خطأ غير متوقع" screen | The screen prints the error message and browser; signed-in errors are also logged to `orgs/{org}/errorLogs`. |
| Huawei phones without Google services | Open the site in Chrome rather than the built-in browser. |

## Roadmap

These are known gaps, not commitments:

- Deploy the Cloud Functions (needs the Blaze plan) and move contract extraction server-side.
- Enable Firebase Storage with per-organization rules instead of Firestore chunks.
- Firebase App Check.
- Native store builds.
- Demo dataset and screenshots for documentation.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

No license has been chosen yet. Until one is added, all rights are reserved by the owner.

## Acknowledgments

Built with [Expo](https://expo.dev), [Firebase](https://firebase.google.com), [Google Gemini](https://ai.google.dev) and [pdf.js](https://mozilla.github.io/pdf.js/).
