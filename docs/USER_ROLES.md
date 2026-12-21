# User roles

[← README](../README.md)

Roles are stored in `users/{uid}.role`. The rules accept an English and an Arabic value for each role, because older accounts were created with Arabic labels.

| Role | Values | Read | Write | Notes |
|---|---|---|---|---|
| Admin | `admin`, `مدير عام`, `مدير النظام` | Everything in the org | Everything in the org | Only role that can read `settings/assistant` (the Gemini key), manage users and invite codes |
| Manager | `manager`, `مدير` | Everything except `settings/assistant` | Operational data | Cannot read protected collections |
| Owner | `owner`, `مالك` | Own `owners/{ownerId}` record; owner-scoped collections where `ownerId` matches; tenants of their units; shared reference data | Owner-scoped records carrying their `ownerId`; their attachments, photos, calendar events | Cannot see other owners' data even through queries |
| Viewer | `viewer`, `مشاهد` | Everything except `settings/assistant` | Nothing | |
| Super-admin | one fixed UID in `firestore.rules` | All orgs | All orgs | Platform support account |

Owner-scoped collections: `properties`, `units`, `contracts`, `payments`, `maintenance`, `bookings`, `expenses`, `vouchers`.

Shared read collections: `cities`, `settings` (except `assistant`), `counters`.

Protected collections (own rules, not reachable through the generic org rule): `auditLogs`, `managedUsers`, `errorLogs`, `aiChats`, `pushSubs`, `pushOutbox`.

## Account status

`users/{uid}.status` must be active. A deactivated account fails `isActive()` and loses all access without deleting its record.

## Joining an organization

```mermaid
flowchart LR
    ADM[Admin creates invite code<br/>role + ownerId] --> CODE[("inviteCodes/{code}<br/>status: pending")]
    USR[New user signs in] --> REG[Enters code]
    REG --> RULE{"Rules: code pending,<br/>orgId, role, ownerId match?"}
    RULE -- yes --> DOC["users/{uid} created"]
    RULE -- no --> DENY[Denied]
```

A user may also create a user document whose `orgId` equals their own UID. That creates a new, empty organization owned by them; it grants no access to any existing organization.

## Sanad and roles

Sanad's page navigation uses the same list of pages the role can open. Admin pages (users, audit log, error log, system settings, assistant settings, backup) are never opened for other roles, and owners do not get staff-only pages.
