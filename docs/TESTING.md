# Testing

[← README](../README.md)

## Unit tests

```bash
npm test
```

Vitest runs the `*.test.ts` files next to the code they test, mostly in `domain/services/` and `lib/`. Last local run for this documentation: **37 files, 561 tests, all passing**, and `npm run typecheck` clean.

What is covered, by area:

| Area | Test files |
|---|---|
| Contracts and schedules | `ContractScheduleService`, `ContractExtractionService`, `RenewalService`, `TransferService`, `ArchiveService` |
| Money | `FinanceService`, `CollectionService`, `ChequeService`, `DepositService`, `OwnerStatementService`, `TenantStatementService`, `OwnerReportService` |
| Units and deeds | `DeedService`, `UnitHistoryService`, `HandoverService`, `BookingService` |
| Owners | `OwnerStamps`, `ownerPreview` |
| Backup | `backupBuilder`, `backupValidator`, `RestorePlanner`, `SnapshotReconciler` |
| Assistant | `InstantAnswers` (intent table, typo correction), `AssistantContext`, `aiMemory`, `aiChats`, `assistantClient`, `voiceTalk` |
| Auth and files | `authRouting`, `RegistrationService`, `fileChunks`, `contractScanClient`, `contractTransactions` |

## Security Rules tests

```bash
npm run test:rules
```

Needs `firebase-tools` (Java runtime for the emulator). `rules-tests/firestore.rules.check.ts` (28 cases) covers: owner accounts seeing only their own data, viewer read-only access, staff and admin access, users from another organization, account documents, user management, the error log, Sanad chats, the usage counter, push subscriptions and push messages, and the admin-only assistant secret. CI runs these before deploying rules.

Not covered yet: invite-code registration (`inviteMatches`) and the super-admin path.

## Before pushing

```bash
npm run verify
```

There are no end-to-end UI tests. Layout changes for the iPhone PWA are verified on a device.
