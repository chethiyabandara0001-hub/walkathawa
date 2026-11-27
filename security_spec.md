# Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants & Relationship Mapping

1. **Master Source of Truth (RBAC)**: Administrative privileges are strictly restricted to:
   - Bootstrapped primary admin `chethiyabandara0001@gmail.com` with `request.auth.token.email_verified == true`.
   - Verified users whose UID exists in `/admins/{uid}`.
   - Verified users whose email is listed in `/settings/admin.data.emails`.
2. **Posts (`/posts/{postId}`)**:
   - Public readers may `get` and `list` ONLY documents where `resource.data.published == true`. Drafts (`published == false`) are strictly invisible to non-admins.
   - Only verified admins may `create`, `update`, or `delete` posts.
   - `createdAt` must equal `request.time` on create and is immutable on update. `updatedAt` must equal `request.time` on create and update.
   - Strict key allowlist (`hasAll` + `hasOnly`) prevents shadow fields; all strings/arrays enforce exact `firebase-blueprint.json` bounds.
3. **Comments (`/posts/{postId}/comments/{commentId}`)**:
   - Master Gate: Creating a comment requires the parent `/posts/{postId}` to exist and be published (`published == true`, or caller is admin) and `incoming().postId == postId`.
   - Comments are immutable once posted (`update: if false`); only verified admins may delete comments.
   - `allow list` validates `resource.data.postId == postId` directly without any `get()` calls (Cost-Optimization Clause).
4. **Public Settings (`/settings/taxonomy`, `/settings/seo`)**:
   - Public `get` allowed for site rendering, taxonomy, SEO keywords, and Cloudflare Worker SSR. `list` on `/settings` is strictly denied.
   - Only verified admins may create or update, with `updatedAt == request.time` and strict key/type/size validation.
5. **PII-Isolated Admin Settings (`/settings/admin`, `/admins/{adminUid}`)**:
   - Strictly isolated from public and non-admin signed-in users (`get` only for `isAdmin()` or self UID on `/admins/{adminUid}`).
   - `list` is denied on `/settings/admin` and `/admins`.
   - Only verified admins may update `/settings/admin`; only the primary admin may write `/admins/{adminUid}`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)

1. **Unauthenticated Post Creation**: Anonymous caller attempts `create` on `/posts/hack-1` with valid post payload.
2. **Unverified Admin Email Spoofing**: Authenticated user with `email: "chethiyabandara0001@gmail.com"` and `email_verified: false` attempts `create` on `/posts/spoof-1`.
3. **Shadow Field Injection on Post Create**: Verified admin attempts `create` on `/posts/shadow-1` with extra ghost field `isFeaturedSuperAdmin: true`.
4. **Immutable `createdAt` Tampering**: Verified admin attempts `update` on `/posts/story-1` altering `createdAt` to a backdated timestamp.
5. **Client-Forged Timestamp**: Verified admin attempts `create` on `/posts/time-1` with `createdAt` set to a client timestamp instead of `request.time`.
6. **Draft Story Enumeration / Read Leak**: Unauthenticated user attempts `get` on draft `/posts/draft-1` (`published: false`) or `list` on `/posts` without filtering `published == true`.
7. **ID Poisoning Attack**: Verified admin attempts `create` on `/posts/bad$id%20with!chars` or a 200-char document ID.
8. **Denial-of-Wallet Oversized Payload**: Verified admin attempts `create` on `/posts/huge-1` with `title` > 300 chars or `images` array > 20 items.
9. **Orphaned Comment Creation**: Caller attempts `create` on `/posts/nonexistent-post/comments/cmt-1` where parent post does not exist.
10. **Cross-Post Comment Hijack**: Caller attempts `create` on `/posts/post-a/comments/cmt-2` with `postId: "post-b"`.
11. **PII Leak on `/settings/admin`**: Signed-in non-admin user attempts `get` on `/settings/admin` to harvest admin email addresses.
12. **Self-Privilege Escalation on `/admins/{uid}`**: Signed-in non-admin user attempts `create` on `/admins/{ownUid}` to grant themselves admin status.
