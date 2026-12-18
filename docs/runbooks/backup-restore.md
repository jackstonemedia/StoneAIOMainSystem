# Backup & restore runbook

## Policy
- Provider-native automated backups/PITR are primary (enable in the
  hosting/Postgres console; verify retention >= 7 days at setup and
  monthly). This repo cannot verify provider settings — the check is
  manual and logged below.
- Belt-and-braces: scheduled `scripts/db-backup.sh` dump copied
  off-host (object storage), newest 14 kept locally by the script.
- Targets: RPO <= 24h (dump) / provider PITR if enabled; RTO <= 4h.

## Backup
    DATABASE_URL=postgresql://... npm run db:backup -- ./backups
Custom-format pg_dump, no owner/privileges. Never commit dumps.

## Restore (destructive)
    CONFIRM_RESTORE=yes DATABASE_URL=postgresql://... \
      npm run db:restore -- ./backups/stoneaio-YYYYMMDD-HHMMSS.dump
Refuses without CONFIRM_RESTORE=yes. Restore into a scratch DB first,
verify table/row counts, then point the app at it or restore to prod
during a maintenance window. After restore: `npx prisma migrate status`
must show the baseline applied (fresh DBs get it from migrate deploy;
restored DBs carry _prisma_migrations from the dump).

## Fresh database (staging / DR rebuild)
    DATABASE_URL=postgresql://... npx prisma migrate deploy
Builds all 133 tables from the Phase 6 baseline squash. CI proves this
on every push (fresh-db job + drift check).

## Existing production DB — one-time baseline step
Before first deploy containing the baseline squash:
    npx prisma migrate resolve --applied 00000000000000_baseline
Without it, migrate deploy tries to create existing tables and fails
loudly (no corruption, deploy just stops).

## Restore drill log
- 2026-12-17 (Phase 6): scratch DB from migrate deploy (133 tables,
  drift-free) -> db-backup.sh (336K dump) -> db-restore.sh into second
  scratch DB -> 134 tables incl. _prisma_migrations, seeded workspace
  row present. PASS.
- Quarterly: repeat into scratch, log date/result here. Provider PITR
  verification: PENDING Jack/hosting choice.
