# organization_db — Prisma migrations

`organization_db` is owned only by Organization Service. Its structure comes from
`docs/erd/pbl6-schema-v3.1.sql` (section `organization_db`) and ADR 0001.

The rules are the same as for Identity — read
[identity-service/prisma/README.md](../../identity-service/prisma/README.md):
migrations are the source of truth, never `prisma db push`, and CHECK
constraints / partial indexes / generated columns live only in SQL and must
never be dropped by a later migration.

## Commands (run in `apps/organization-service`)

```bash
pnpm db:migrate        # prisma migrate deploy
pnpm db:check-drift    # migrations vs schema.prisma (needs ORGANIZATION_SHADOW_DATABASE_URL)
pnpm prisma:generate   # Prisma Client into src/generated (not in git)
```

Changing the schema: `pnpm db:migrate:dev --create-only --name <change>`, review
the SQL (remove any DROP of the raw-SQL objects), then `pnpm db:migrate:dev`
and `pnpm db:check-drift`.

Verified on 2026-10-13 against PostgreSQL 17.11: `0001_init` applies cleanly
and twice in a row; both diffs (migrations ↔ schema, database ↔ schema) are empty.

ADR 0022 adds nullable branch ownership (service cases/notifications), site routing revision and the WO site routing projection. Apply the new migration; historical rows are not assigned from a user or current site automatically. See [branch runbook](../../../docs/user-guide/branch-service-management.md).

## Đề xuất nâng cấp gói (15/12/2026)

Migration `20261215120000_subscription_upgrade_requests` thêm yêu cầu nâng cấp, snapshot và khóa duy nhất một yêu cầu mở mỗi tenant. Xem [hướng dẫn](../../../docs/user-guide/subscription-upgrades.md). Không đổi kỳ/hợp đồng chỉ bằng gửi hay tiếp nhận đề xuất.
