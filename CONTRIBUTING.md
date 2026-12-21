# Contributing

[README](README.md) · [العربية](README.ar.md)

DTG Rentals is an in-house system for a private company. Outside contributions are welcome for bugs and documentation; feature work should be discussed with the owner first.

## Before you start

1. Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and the notes in `CLAUDE.md`.
2. Use your own Firebase project. Never test against production data.
3. Do not include real names, phone numbers, contract numbers or amounts in issues, commits, screenshots or test fixtures.

## Workflow

1. Branch from `main`.
2. Keep business logic in `domain/services/` with tests.
3. Run `npm run verify` (typecheck + tests). If you touch `firestore.rules`, also run `npm run test:rules` and add a case.
4. Open a pull request into `main` describing what changed and how you checked it. Mention anything you could not test on a real iPhone or Android device.
5. Only maintainers push to `production`.

## Commit messages

Short and specific. Arabic or English are both fine.

## Security issues

See [docs/SECURITY.md](docs/SECURITY.md). Do not report vulnerabilities in public issues.
