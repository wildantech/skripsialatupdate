# Firestore Security Specification — Wildtech SIG

## 1. Data Invariants
1. **PII Isolation (`/users/{userId}`)**: User profiles containing `email` and `photoURL` can ONLY be read, created, or updated by `request.auth.uid == userId`. Collection `list` on `/users` is strictly denied (`false`).
2. **Parcel Ownership (`/parcels/{parcelId}`)**: Every parcel MUST belong to an existing verified Google user (`uid == request.auth.uid`), with `id == parcelId`, valid geometry (`coordinates.size() <= 500`), valid samples (`samples.size() <= 200`), and server timestamps (`createdAt == request.time`, `updatedAt == request.time`).
3. **Immutable Ownership & Identity**: `uid`, `id`, and `createdAt` can NEVER be modified after creation.
4. **Master Gate for Parcel Photos (`/parcels/{parcelId}/photos/{photoId}`)**: A photo cannot be created, updated, or deleted unless the parent `/parcels/{parcelId}` exists AND `parent.uid == request.auth.uid`. Incoming photo `isShared` must match `parent.isShared`.
5. **Cross-Device Viewing**: Private parcels (`isShared == false`) are readable/listable ONLY by `uid == request.auth.uid` (e.g., logging in on another phone with the same account). Shared parcels (`isShared == true`) are listable/readable by signed-in users without exposing user PII (`email` is never stored on `/parcels`).
6. **Payload Size Guards**: All strings have strict `.size()` bounds; photo `dataUrl` is capped at `220,000` chars (~165 KB binary JPEG) and validated against `^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: `get /parcels/parcel-1` with `auth = null` -> DENIED.
2. **Unverified Email Write**: `create /parcels/parcel-2` with `email_verified = false` -> DENIED.
3. **Cross-User PII Read**: `get /users/otherUserUid` by `uid = attackerUid` -> DENIED.
4. **Users Collection Scrape**: `list /users` by any signed-in user -> DENIED.
5. **Identity Spoofing on Create**: `create /parcels/parcel-3` with `uid: "victimUid"` while signed in as `attackerUid` -> DENIED.
6. **Shadow Field Injection**: `create /parcels/parcel-4` containing ghost field `isAdmin: true` -> DENIED (`hasOnly` rejects).
7. **ID Poisoning**: `create /parcels/a..invalid$$$id` or 200-char ID -> DENIED (`isValidId` rejects).
8. **Timestamp Forgery**: `create /parcels/parcel-5` with client-backdated `createdAt` (`!= request.time`) -> DENIED.
9. **Immutable Owner Hijack on Update**: `update /parcels/parcel-1` attempting to change `uid` -> DENIED.
10. **Orphaned / Unauthorized Photo Upload**: `create /parcels/victimParcel/photos/p1` by `attackerUid` -> DENIED (Master Gate `get()` on parent fails).
11. **Oversized Image / Arbitrary URI Injection**: `create /parcels/myParcel/photos/p2` with `dataUrl: "https://evil.com/x.html"` or > 220KB string -> DENIED (`matches` + `.size()` rejects).
12. **Blanket List Query Bypass**: `list /parcels` without constraining `uid == request.auth.uid` or `isShared == true` -> DENIED (Firestore rejects unconstrainted query against `resource.data` rule).
