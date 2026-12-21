# Firebase

[← README](../README.md)

Project ID: `dtg-rentals` (see `.firebaserc`). Plan: **Spark** (free).

## Services in use

| Service | Status | Notes |
|---|---|---|
| Authentication | In use | Email/password and Google |
| Cloud Firestore | In use | All application data |
| Hosting | In use | Two sites: staging and production (`firebase.json`) |
| Storage | Not used | `storage.rules` deny every read and write on purpose |
| Cloud Functions | Not deployed | Source in `functions/`; needs the Blaze plan |

## Firestore layout

```text
users/{uid}                    role, orgId, ownerId, status
inviteCodes/{code}             pending invites (orgId, role, ownerId)
appUpdates/{id}                release notes shown in the app
orgs/{orgId}/
  properties, units, owners, tenants, contracts, payments,
  maintenance, bookings, expenses, vouchers, paymentRequests,
  cities, attachments, fileChunks, photos, calendarEvents, counters,
  settings/{doc}               settings/assistant is admin-only
  auditLogs, errorLogs, aiChats, managedUsers,
  pushSubs, pushOutbox, usage/{month}
```

Title deeds are stored on the unit (`titleDeed`). The list above is a summary; `firestore.rules` and `domain/models.ts` are the source of truth.

## Rules deployment

Rules are deployed only from the `production` branch, and only after the `Firestore Rules Tests` job passes on the emulator. Do not deploy rules by hand.

## Indexes

Composite indexes are declared in `firestore.indexes.json`.

## Free-tier constraints and how the code works around them

| Constraint | Workaround in the code |
|---|---|
| No Cloud Functions | Overdue detection and counters in the client; Web Push from GitHub Actions |
| Server-only secrets | VAPID keys live in `_ops/vapid`, a path no client rule matches (denied by default) |
| No Storage | Files stored as chunks in `fileChunks` (Firestore document size limit applies) |
| Read quotas | Audit log loads the latest 300 entries; thumbnails instead of full images at startup |

## Client configuration

The web config (`apiKey`, `authDomain`, `projectId`, …) is read from `EXPO_PUBLIC_FIREBASE_*` variables at build time. These identify the project; they do not grant access by themselves. Access is decided by Security Rules. The key should still be restricted (see [SECURITY.md](SECURITY.md)).
