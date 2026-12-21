# Architecture

[← README](../README.md)

## Shape of the system

DTG Rentals is a client-heavy application. There is no application server in production: the Expo web build talks directly to Firebase Auth and Cloud Firestore, and Security Rules are the authorization layer. Two jobs run outside the browser, both on GitHub Actions: the build/deploy pipeline and the twice-daily Web Push job.

```mermaid
flowchart TB
    subgraph Browser["Browser / installed PWA"]
      R["expo-router screens"] --> P["AppProvider<br/>(auth, role, org, live subscriptions)"]
      P --> S["domain/services<br/>(pure TypeScript)"]
      P --> L["lib/firestoreService"]
      R --> A["Sanad (components/ai/AiOrb)"]
      A --> E["lib/aiEngine · lib/geminiLive"]
    end
    L <--> F[("Firestore")]
    P --> AU["Firebase Auth"]
    E --> G["Gemini API / Gemini Live"]
    J["GitHub Actions<br/>scripts/push-daily.ts"] -->|REST + OAuth token| F
    J -->|Web Push| Browser
```

## Layers

| Layer | Folder | Rule |
|---|---|---|
| Screens | `app/` | Presentation and navigation only. Read from context, call services. |
| State | `context/` | One subscription per collection for the active organization; derived data is memoized here. |
| Domain | `domain/services/` | Pure functions and classes over `domain/models.ts`. No React, no Firebase. Every service has a `.test.ts` beside it. |
| Infrastructure | `lib/` | Firebase reads/writes, file chunking, backup, push subscription, AI clients, voice. |

## Data loading

- On sign-in, `AppProvider` reads `users/{uid}` to get `orgId`, `role`, `ownerId` and `status`, then subscribes to the collections under `orgs/{orgId}`.
- Owner accounts subscribe with queries filtered by their `ownerId`, matching what the rules allow.
- The audit log loads only the latest 300 entries at start (`AUDIT_INITIAL`); the full log is loaded on its own page.
- File contents are never stored inside attachment records. They are split into `fileChunks` documents; images keep a small thumbnail in `uri` and the full image in chunks. This keeps the startup download small.

## Main data flow: recording a payment

```mermaid
sequenceDiagram
    participant U as Staff
    participant S as record-payment screen
    participant D as domain services
    participant F as Firestore
    U->>S: mark installment paid (amount, date, method)
    S->>D: validate, compute remaining balance
    S->>F: update payments/{id} status=paid, paidDate
    S->>F: append auditLogs entry
    F-->>S: snapshot update
    S-->>U: dashboard, reports and owner statement reflect it
```

## Offline and caching

`public/sw.js` caches the static shell and serves `offline.html` when there is no network. Firestore's own cache keeps recent data readable offline. After a deploy, the service worker updates on the next launch; a crash on a stale bundle triggers one automatic hard reload from the error boundary.

## iPhone layout

The iPhone PWA gives the app a viewport shorter than the screen. `app/+html.tsx` pins `#root` with `position: fixed; inset: 0` and computes the bottom gap; the bottom bar, sidebar and Sanad read it through `useBottomGap()`. This was tuned on devices and should not be changed casually (see `CLAUDE.md`).

## Cloud Functions (not deployed)

`functions/src/index.ts` contains `dailyContractExpiry`, `dailyPaymentOverdue`, `generateReceiptNumber`, `weeklyIntegrityCheck` and `extractContract`. They require the Blaze plan. Today the equivalent work happens in the client (overdue status, receipt counters, contract scan with the admin's Gemini key) and in `scripts/push-daily.ts`.
