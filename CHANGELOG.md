# Changelog

Notable changes, newest first. The app has no tagged releases; entries are grouped by month from the commit history and the in-app release notes.

## December 2026

### Added
- Sanad voice conversation on Gemini Live, with read-only tools (result cards, open screen, open item) and role-checked navigation.
- Sanad instant answers computed on device, with typo-tolerant intent matching.
- Tappable Sanad result cards with amount bars and a per-person owner card.
- Owner vs. beneficiary awareness in Sanad (units whose rent a person receives).
- "Wrong answer" feedback and the admin page *أسئلة سند* (top questions, unanswered, marked wrong, share answered without a model call).
- New animated Sanad sphere (voice screen, panel and launcher).
- Microphone mute that disables the track, screen wake lock during voice sessions.
- Prompt to enable push notifications shortly after opening the installed app.
- Monthly filter in financial reports; per-country totals follow the selected month.
- Winter snow theme, on by default and switchable per user.

### Changed
- Overdue and due-today amounts on the home screen are converted to SAR.
- Sanad's proactive alert is spoken at most once every five hours unless it changes.

### Fixed
- Editing a unit no longer recomputes its annual rent from the rounded monthly rent.
- Error card no longer shows `[object Object]`; assistant diagnostics are excluded from the error count.
- The error screen now shows the error message and browser to help diagnose device-specific crashes.

## Earlier

Earlier history is in `git log` and the in-app release notes (`appUpdates`).
