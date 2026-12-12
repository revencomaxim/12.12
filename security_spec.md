# Firestore Security Specification (Phase 0)

## Data Invariants
1. **Strict Single-Tenant Isolation**: Every document under `/users/{userId}` and its subcollections (`scripts`, `styles`, `brainstorms`, `chats`, `tracks`, `analyses`, `notes`) is readable and writable strictly by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. **Ownership Integrity**: Every subcollection document must declare `ownerId == request.auth.uid`, and `ownerId` plus `createdAt` are immutable after creation.
3. **Path ID Hardening**: All single-document operations (`get`, `create`, `update`, `delete`) validate `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars). `list` operations check `resource.data.ownerId == request.auth.uid` without calling `get()` or `exists()`.
4. **Strict Keys & Volumetric Bounds**: Every `create` checks `hasAll` + `hasOnly` (blocking shadow fields), every `update` checks `affectedKeys().hasOnly(...)` AND re-runs `isValid[Entity](incoming())`, every string has an explicit `.size()` ceiling matching `firebase-blueprint.json`, and every list has an explicit `.size()` ceiling plus first-element type check.
5. **Server Timestamp Integrity**: `createdAt == request.time` on `create`, and `updatedAt == request.time` on `create` and `update`.

## The Dirty Dozen Adversarial Payloads
1. **Unauthenticated Read/Write**: `request.auth == null` attempting to read `/users/alice/scripts/s1` or `/users/alice/notes/n1` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: `request.auth.uid == "alice"` with `email_verified: false` creating a script or note -> `PERMISSION_DENIED`.
3. **Cross-User Read/List**: `bob` attempting to `get` or `list` `/users/alice/scripts` or `/users/alice/notes` -> `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: `alice` creating `/users/alice/notes/n1` with `ownerId: "bob"` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Create**: `alice` creating a script or note with extra ghost field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Update**: `alice` updating a script or note with ghost field `role: "superadmin"` -> `PERMISSION_DENIED`.
7. **Immutable Field Mutation**: `alice` modifying `ownerId` or `createdAt` on an existing script or note -> `PERMISSION_DENIED`.
8. **Client-Spoofed Timestamp**: `alice` supplying a backdated `createdAt` or `updatedAt != request.time` -> `PERMISSION_DENIED`.
9. **Path ID Poisoning**: `alice` creating `/users/alice/notes/<200-char-junk-id>` or invalid chars `../hack` -> `PERMISSION_DENIED`.
10. **String Size Exhaustion**: `alice` writing a 500KB `content` (> 4000 chars) or `title` (> 180 chars) -> `PERMISSION_DENIED`.
11. **Array Size / Element Type Poisoning**: `alice` writing 100 items into `timeline` (> 20) or putting a number as `timeline[0]` -> `PERMISSION_DENIED`.
12. **Invalid Enum Value**: `alice` creating a note with `status: "hacked"` or `category: "invalid"`, or a chat thread with `model: "gpt-4"` -> `PERMISSION_DENIED`.
