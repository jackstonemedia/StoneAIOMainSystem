# Archived migrations (pre-Phase 6 squash)

These 29 migrations assumed core tables already existed (the original
baseline was a UTF-16 SQLite file outside prisma/migrations/), so a
fresh database could never be built with `prisma migrate deploy`.
Phase 6 replaced them with `prisma/migrations/00000000000000_baseline`
generated from schema.prisma (133 tables).

Existing production DB: before deploying a build containing the
baseline, run once:

    npx prisma migrate resolve --applied 00000000000000_baseline

That records the baseline as applied without running its SQL (the
tables already exist). Fresh/staging/DR databases need nothing:
`npx prisma migrate deploy` builds everything.

Kept for history/audit only. Do not move these back into
prisma/migrations/.
