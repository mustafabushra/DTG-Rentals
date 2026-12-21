# Sanad (سند) — the assistant

[← README](../README.md)

## What Sanad can and cannot do

| Can | Cannot |
|---|---|
| Answer questions about the organization's data that the current user may read | Create, edit or delete any record |
| Show a card of results with tappable rows that open the matching page | Open pages the current role may not open |
| Open screens, properties, units and tenants by name | Reveal the assistant key |
| Speak Arabic (default) or English | Reply in any other language |

## Answer pipeline (text)

```mermaid
flowchart TD
    Q[Question] --> I{Instant answer?<br/>InstantAnswers.ts}
    I -- yes --> A1[Answer from local data<br/>no network]
    I -- no --> M{Same question,<br/>same data hash?}
    M -- yes --> A2[Stored answer<br/>aiMemory.ts]
    M -- no --> G[Gemini with compact context<br/>aiEngine.ts]
    A1 --> LOG[logQuestion]
    A2 --> LOG
    G --> LOG
```

`InstantAnswers.ts` covers overdue payments, collections (this month, last month), who paid, upcoming cheques, renewals, vacant units and a summary. A Levenshtein-based vocabulary corrects common speech-to-text mistakes while a keep-list protects words such as `الماضي` from being "corrected".

## Voice

- Primary: **Gemini Live** over WebSocket (`lib/geminiLive.ts`). Input 16 kHz PCM, output 24 kHz PCM, server-side voice activity detection, input/output transcription on.
- Tools exposed to the model: `show_details` (topic + optional person name), `open_screen`, `open_item`. All are read-only.
- A language guard checks each reply against the user's language and interrupts if the model drifts.
- The proactive "most important today" alert is spoken at most once per five hours per device unless its content changes.
- The mute button disables the microphone track and tells the server the turn ended.
- A wake lock keeps the screen on during the session (where the browser supports it).
- Fallback when Live is unavailable: record → transcribe → same answer pipeline → recorded clips (`public/sanad/`) or Gemini TTS.

## Owners and beneficiaries

Sanad's context lists, for each owner, the properties registered in their name and the units whose rent they receive (the unit's `ownerId`), including units inside a property registered to someone else. Rent amounts are taken from the active contract, not recomputed from the unit's monthly rent.

## Key and cost

- The Gemini key is entered in *Assistant settings* and stored in `orgs/{orgId}/settings/assistant` (admin-read only).
- Monthly usage caps are kept in `orgs/{orgId}/usage/{month}` so the free tier is not exceeded.
- Instant and cached answers cost nothing; the admin page *أسئلة سند* shows the share of questions answered without a model call.

## Learning from use

Every question is stored in `errorLogs` with `where = sanad-q` (question, first 500 characters of the answer, source). "Wrong answer" feedback is stored as `sanad-bad`; unanswered intents as `sanad-miss`. These entries are hidden from the error log and the dashboard error count. No audio is ever stored.

## Known limitations

- Voice quality and latency depend on Gemini Live availability for the configured key.
- On iPhone, the microphone may need a tap to reopen after some interruptions.
- Wake lock needs iOS 18.4+ for Home Screen web apps.
- Sanad is an AI system and can be wrong; the UI says so under the conversation.
