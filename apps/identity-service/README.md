# Identity Service

Seed hệ thống chuẩn: từ root chạy `pnpm demo:seed`; để xóa dữ liệu local và nạp lại chạy `pnpm demo:reset` khi backend đã dừng. [Catalog, 14 tài khoản và kịch bản hai chi nhánh](../../docs/user-guide/demo-data.md). Các seed riêng bên dưới phục vụ chuẩn bị danh mục của từng service.

M3 Notification directory: tenant user invite, activation, role/status changes
and accepted Organization membership events enqueue
`NotificationRecipientSnapshot.v1` in a transactional outbox with a monotonic
per-user revision. Backfill existing users with
`pnpm recipient:bootstrap <tenant-uuid>`; a failed run resumes on retry. The
`NotificationRecipientBootstrapCompleted.v1` marker means all snapshots were
queued, not that Notification has consumed them. See ADR 0017.

Owns authentication, accounts, the fixed RBAC catalog and sessions
(`identity_db`). Reference implementation for the other NestJS services:
validated configuration, Prisma migrations with drift check, unit + e2e tests
against a real PostgreSQL.

- Port: `IDENTITY_SERVICE_PORT` (default 3001)
- Database: `IDENTITY_DATABASE_URL` — see [prisma/README.md](prisma/README.md)
- All settings: root [`.env.example`](../../.env.example), validated at startup by
  [`src/config/env.validation.ts`](src/config/env.validation.ts)

## API

HU-04 bổ sung `POST /auth/change-password`, `/auth/forgot-password` (cũng dùng resend)
và `/auth/reset-password`: **PENDING_OWNER_APPROVAL**. Xem
[changeset và cấu hình](../../docs/planning/hu04-identity-review.md),
[schema delta](../../docs/erd/hu04-password-recovery.md),
[contract Web/Gateway](../../docs/api/identity-password-otp.md),
[OpenAPI](../../docs/api/identity.yaml). Migration mới phải chạy trước Identity.
Đổi/reset thu hồi refresh sessions; access JWT tại service khác hết hiệu lực theo
TTL của ADR 0004. Không hỗ trợ SMS trong changeset này.

| Method | Path | Auth | Body | Result |
|---|---|---|---|---|
| `GET` | `/health` | — | — | `200 {status, database}` / `503` |
| `POST` | `/auth/login` | — | `{email, password, scope?, tenantCode?}` | `200` tokens + profile |
| `POST` | `/auth/refresh` | — | `{refreshToken}` | `200` new token pair |
| `POST` | `/auth/logout` | — | `{refreshToken}` | `204` (always) |
| `POST` | `/auth/change-password` | Bearer | `{currentPassword, newPassword}` | `204` / revoke Identity sessions |
| `POST` | `/auth/forgot-password` | — | `{email}` | `202` generic response + challengeId |
| `POST` | `/auth/reset-password` | — | `{challengeId, otp, newPassword}` | `204` / revoke Identity sessions |
| `GET` | `/auth/me` | Bearer | — | `200` profile |
| `GET` | `/users` | Bearer + `user:read` | Query filters | Tenant or customer-scoped page |
| `POST` | `/users` | Bearer + `user:manage` | Invite input | `201` INVITED user; token only when local exposure is enabled |
| `POST` | `/users/activate` | Activation token | `{token, password}` | `200` tokens + ACTIVE profile |
| `GET` | `/users/:id` | Bearer + `user:read` | — | `200` profile / `404` outside scope |
| `PATCH` | `/users/:id/roles` | Bearer + `role:assign` | `{roles}` | `200` updated profile |
| `POST` | `/users/:id/status` | Bearer + `user:manage` | `{status}` | `200` updated profile |
| `POST` | `/platform/tenants/:tenantId/admins` | Platform Admin | `{email, fullName, phone?}` | `201` INVITED Tenant Admin; token only when local exposure is enabled |
| `POST` | `/platform/tenants/:tenantId/admins/:id/status` | Platform Admin | `{status}` | `200` updated Tenant Admin / `409` last active admin |
| `PATCH` | `/platform/tenants/:tenantId/admins/:id/roles` | Platform Admin | `{roles: []}` or `{roles: ["TENANT_ADMIN"]}` | `200` updated roles / `409` last active admin |

Invitation tokens expire after 24 hours. `IDENTITY_EXPOSE_ACTIVATION_TOKEN`
defaults to `false`; set it to `true` only for local development or tests that
need to copy the token. The service rejects this setting in production.
With SMTP configured, Identity stores an encrypted activation link in a
private, retryable job created with the account token. It sends the link by
email and never publishes it in RabbitMQ. Production requires SMTP,
`IDENTITY_ACTIVATION_URL_BASE` ending in `#token=`, and a 32-byte hex
`IDENTITY_ACTIVATION_ENCRYPTION_KEY`. Drain pending jobs before rotating the
key; see ADR 0017 and the M3 demo runbook.
| `GET` | `/internal/users/:id` | Tenant staff or scoped Customer Admin token | — | Tenant-scoped identity snapshot |
| `GET` | `/internal/users` | Tenant staff token | `role`, `status`, pagination | Tenant-scoped minimal user page |

`/health`, `/auth/login`, `/auth/refresh`, `/auth/logout`,
`/auth/forgot-password`, `/auth/reset-password`, and `/users/activate` are
`@Public()`; `/auth/change-password` and every other route need a token (global
guards of `@pbl6/auth`). The profile returned by login and `/auth/me` includes
`customerId` (ADR 0003).

Errors carry a stable `code`: `INVALID_CREDENTIALS` (401), `ACCOUNT_NOT_ACTIVE`
(403), `TENANT_NOT_ACTIVE` (403), `INVALID_REFRESH_TOKEN`, `REFRESH_TOKEN_EXPIRED`,
`REFRESH_TOKEN_REUSED`, `INVALID_ACCESS_TOKEN` (401). Unknown body fields are
rejected with 400.

## Behaviour

**Login scope (ADR 0001).** Business clients send `scope: business` and use the account's globally unique email. Older clients can still provide `tenantCode` to limit the lookup to one tenant. Platform Admin clients send email and password. Identity loads the tenant's status from `tenant_directory` and uses the stored account's tenant ID in the token.
Wrong password, unknown email and unknown tenant code return the same 401;
account/tenant status is revealed (403) only after the password is proven.

**Who can log in.** Only `ACTIVE` accounts of an `ACTIVE` tenant. `INVITED`
accounts (no password yet, or invitation not completed), `SUSPENDED` and
`DISABLED` accounts are refused.

**Access token** — HS256 JWT, `JWT_ACCESS_TTL_SECONDS` (default 15 min):

```json
{ "sub": "<user id>", "sid": "<session id>", "tenant_id": "<uuid|null>",
  "user_type": "PLATFORM_STAFF|TENANT_STAFF|CUSTOMER", "roles": ["DISPATCHER"],
  "customer_id": "<uuid|null>",
  "iss": "pbl6-identity", "aud": "pbl6", "iat": 0, "exp": 0 }
```

`customer_id` is the customer of a CUSTOMER account's ACTIVE link in
`user_customer_links`, else `null` (ADR 0003). Permissions are not in the
token: every service derives them from `roles` with the shared catalog in
`@pbl6/auth` (ADR 0004). Other services verify tokens with
`AccessTokenVerifier` of `@pbl6/auth`; `src/auth/token.service.spec.ts` checks
that tokens issued here pass that verifier.

**Refresh token** — opaque random 256-bit string; only its SHA-256 hash is
stored in `auth_sessions.refresh_token_hash`.
- Every refresh rotates: the old session row is revoked and a new one is
  created with the **same absolute expiry** (`REFRESH_TOKEN_TTL_DAYS` from login).
- Presenting a revoked token (reuse) revokes **all** active sessions of the
  account. Clients must therefore not send two refreshes in parallel with the
  same token; only one succeeds.
- Refresh re-checks account and tenant status.
- Logout revokes the session; `/auth/me` then fails even with an unexpired
  access token. Other services that only verify the JWT will accept it until
  it expires (short TTL by design).

**Passwords** — bcrypt (`bcryptjs`, `BCRYPT_COST`, default 12). Logins for
unknown accounts still run a bcrypt comparison to keep timing similar.

**Time zone** — Prisma connections pin the session time zone to UTC
(`createPrismaAdapter` of `@pbl6/service-kit/prisma`); without it the pg
adapter shifts every `TIMESTAMPTZ` on servers not running in UTC.

**Events consumed** (queue `identity-service.directory`, only when
`RABBITMQ_URL` is set — [events.md](../../docs/architecture/events.md)):

| Event | Read model |
|---|---|
| `TenantCreated` v1, `TenantStatusChanged` v1 | `tenant_directory` (login scope, tenant status) |
| `CustomerMembershipChanged` v1 | `user_customer_links` (`customer_id` claim) |

The handler ([`src/events/directory-event.handler.ts`](src/events/directory-event.handler.ts))
is idempotent (inbox `processed_events`) and ignores changes older than the
stored row. Failures are retried, then dead-lettered to
`identity-service.directory.dlq`. Logs are JSON lines with the request's or
event's correlation id.

## Commands

```bash
pnpm db:migrate        # prisma migrate deploy
pnpm db:check-drift    # migrations vs schema.prisma (needs IDENTITY_SHADOW_DATABASE_URL)
pnpm db:seed           # provisional permission catalog
pnpm db:seed:dev       # + demo tenant MP and demo accounts
pnpm start:dev
pnpm test              # unit tests (no database)
pnpm test:e2e          # API + event-handler tests on IDENTITY_TEST_DATABASE_URL (name must contain "test"; read from .env)
pnpm lint && pnpm typecheck
```

The development seed creates 18 active accounts (one Platform Admin, one Tenant Admin, eight branch employees and eight customer accounts) and one pending Tenant Admin invitation for TD-TECH. The full demo adds three staff invitations with primary branches, including one activated account. No new Dispatcher is assigned. Password comes from `SEED_DEMO_PASSWORD`. Reruns preserve existing passwords/status/roles. The seed restores the eight fixed RBAC roles after a development reset and publishes recipient snapshots for newly created accounts. [Full account table](../../docs/user-guide/demo-data.md).

## User management (M1)

Tenant Admin may invite and assign the fixed staff and customer roles listed in
ADR 0006, including Technician and Customer User, but cannot grant Tenant Admin.
Customer Admin can invite Customer User and manage Customer User accounts
with active links to its own customer, or unlinked accounts it
invited. The internal user lookup applies the same narrow rule so Organization
can verify the membership request. A link to another customer returns 404 even
when this admin originally invited the user. New Customer Users must be linked
through Organization's membership API before customer-scoped access works.
Platform Admin can invite a Tenant Admin only for an active tenant in the local
tenant directory. Users cannot change their own role or status; only Platform
Admin can suspend or reactivate Tenant Admin, and the last active Tenant Admin
cannot be suspended. The service uses the shared
`ASSIGNABLE_ROLES` and `dataScope` rules from `@pbl6/auth`.

The raw activation token is returned by the invite endpoint only when
`IDENTITY_EXPOSE_ACTIVATION_TOKEN=true` outside production.
Activation consumes it once and sets the password. Locking an account revokes
its Identity sessions. The OpenAPI contract is
[`docs/api/identity.yaml`](../../docs/api/identity.yaml).

The gateway enforces the login rate limit and returns 404 for external
`/internal/*` requests. Password recovery is tracked separately under HU-04 and
is pending owner review; Identity event outbox is not part of this M1
implementation.
