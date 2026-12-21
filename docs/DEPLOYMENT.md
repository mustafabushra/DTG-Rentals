# Deployment

[← README](../README.md)

## Branches

| Branch | Deploys to |
|---|---|
| `main` | Staging Hosting site |
| `production` | Production Hosting site and Firestore rules |

Release flow: commit to `main`, check staging, then push the same commit to `production`.

```bash
git push origin main
git push origin main:production
```

## Pipeline (`.github/workflows/deploy.yml`)

1. **Build** — `npm ci`, `npm run typecheck`, `npm test`, `npm run build`; uploads `dist/`.
2. **Firestore Rules Tests** — runs `rules-tests/` on the emulator.
3. **Deploy Firestore Rules** — production only, after rules tests pass.
4. **Deploy to Staging / Production** — Firebase Hosting from the build artifact.

## Required GitHub secrets

| Secret | Used by |
|---|---|
| `EXPO_PUBLIC_FIREBASE_*`, `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | Build |
| `FIREBASE_SERVICE_ACCOUNT` | Hosting deploy |
| `FIREBASE_TOKEN` | Rules deploy and the daily push job |

Secret values are never printed; the build step lists variable names only.

## Daily push job (`.github/workflows/push-daily.yml`)

Runs `scripts/push-daily.ts` on a schedule (morning and afternoon, Saudi time) and also processes the push outbox. VAPID keys are read from Firestore (`_ops/vapid`), not from the repository.

## After a deploy

Installed PWAs pick up the new version on the next launch. Users who see an old version should close the app completely and open it twice.

## Native builds

`eas.json` has `development`, `preview` and `production` profiles. The `submit` block still contains placeholders (`YOUR_APPLE_ID`, `YOUR_ASC_APP_ID`, `YOUR_TEAM_ID`, `./google-play-key.json`) and must be completed, and the key file kept out of git, before any store submission.
