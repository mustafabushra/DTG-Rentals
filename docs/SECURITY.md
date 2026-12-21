# Security

[← README](../README.md)

## Reporting a vulnerability

Do not open a public issue. Contact the repository owner privately through GitHub (a private security advisory on this repository) and include steps to reproduce.

## Model

1. **Rules are the authority.** The client has no privileged path. Every read and write is decided by `firestore.rules`.
2. **Organization isolation.** Data lives under `orgs/{orgId}`; the caller's `users/{uid}.orgId` must match.
3. **Owner isolation.** Owner accounts read and write only documents whose `ownerId` (or owner stamp) is their linked owner, and only tenants of their own units.
4. **Least privilege for secrets.** The Gemini key is in `settings/assistant`, readable by admins only. VAPID keys are in `_ops/vapid`, which no client rule allows.
5. **Protected collections** (`auditLogs`, `managedUsers`, `errorLogs`, `aiChats`, `pushSubs`, `pushOutbox`) have dedicated, narrower rules.
6. **Storage is closed.** `storage.rules` deny everything until per-organization rules with custom claims are in place.
7. **Rules are tested** on the emulator in CI before every rules deploy.

## Public identifiers vs. secrets

The Firebase web configuration (including `apiKey`) and the Android `google-services.json` identify the project; they are designed to ship inside clients and do not grant data access. They appear in this repository (in `google-services.json`, `set-admin.mjs` and the iPhone widget files). They should be protected with:

- API key restrictions in Google Cloud Console (HTTP referrers for the web key, package + SHA-1 for the Android key, and an API allow-list);
- Firebase App Check (not enabled yet).

The `client_secret` in `scripts/push-daily.ts` is the public OAuth client of `firebase-tools`, used to exchange the `FIREBASE_TOKEN` secret; it is not a project secret.

## What must never be committed

- Service account JSON files, `google-play-key.json`, Apple keys (`.p8`, `.p12`)
- `.env` / `.env.local` with real values
- The Gemini key or any other model key
- Exports or backups of organization data
- Screenshots that show real tenants, owners, phone numbers, IBANs or contract numbers

## Operational notes

- The repository is public. Anything printed in a GitHub Actions log is public too: workflows must never print user data or secret values.
- `FIREBASE_TOKEN` gives broad access to the project; rotate it if it is ever exposed.
- One platform super-admin UID is hard-coded in the rules for support access.
- Any signed-in Google account can create a new, empty organization whose ID is its own UID. This does not grant access to existing organizations.

## Findings from the documentation review (December 2026)

These were found while preparing this documentation. Nothing was changed or deleted; they need an owner's decision.

| # | Finding | Risk | Suggested action |
|---|---|---|---|
| 1 | Branch `tmp-read-errors` (public) contains workflows that read production Firestore with `FIREBASE_TOKEN`, and 62 workflow runs whose logs are public | Run logs may include fragments of production records | Delete the branch and its workflow runs from GitHub (Actions → filter by branch → delete each run; Branches → delete) |
| 2 | A file named `ops.key` (512 bytes) was committed and later removed on `tmp-read-errors` | If it was used to encrypt anything published, that data can be decrypted | Treat the key as exposed and never reuse it; delete the branch |
| 3 | `push-daily.yml` runs every 5 minutes and relies on the repository being public for free Actions minutes | Making the repository private would exceed the free minutes quickly | Decision: the repository stays public. Reduce the schedule first if that ever changes |
| 4 | Web and Android API keys are in tracked files | Abuse of quota if keys are unrestricted | Confirm key restrictions in Google Cloud Console; enable App Check |
| 5 | `set-admin.mjs` hard-codes the super-admin UID and tries to write a role with the client SDK | Misleading script; the UID is also in the rules | Move maintenance scripts to a private place or document them |
| 6 | `.gitignore` did not ignore `.env` or key files | Accidental commit of secrets | Patterns added in this change |
| 7 | `eas.json` points to `./google-play-key.json` | The key could be committed by mistake | Ignored in `.gitignore` in this change |
