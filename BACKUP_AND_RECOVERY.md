# Backup & Disaster Recovery Plan — Beyond Syntax

## 1. Current State
- **Database:** Supabase PostgreSQL (`rfxcofrumzignqvaatlu`).
- **Source Code:** GitHub `prajwalprajju1017-jpg/beyond-Syntax` (branch `main`).
- **Container & Build Definitions:** `Dockerfile`, `render.yaml`, `vercel.json` version-controlled in Git.
- **Note:** On Supabase Free tier, automatic daily backups / Point-in-Time Recovery (PITR) are limited compared to Pro. Confirm backup availability in Supabase Dashboard → **Database → Backups**.

## 2. Recommended Backup Schedule
- **Weekly (manual/CI export on Free tier):** Export schema + data with `pg_dump` (encrypted offline storage, never committed to Git).
- **Before any schema migration or bulk DELETE:** Always run a fresh `pg_dump` or Supabase snapshot first.
- **Pro Tier upgrade option:** Enables automatic daily backups and Point-in-Time Recovery.

## 3. Manual Export & Restore Procedure
```bash
# Export (replace placeholders; never commit the .sql file!)
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --file=beyond_syntax_backup_YYYYMMDD.dump

# Restore into a SEPARATE staging/empty database first to verify
pg_restore --clean --if-exists --no-owner --dbname="$STAGING_DB_URL" beyond_syntax_backup_YYYYMMDD.dump
```

## 4. Accidental Deletion Recovery
1. Stop further writes immediately (pause Render service if needed).
2. Restore the latest verified dump into a **new staging database** first.
3. Inspect recovered row counts across all 17 `public` tables.
4. Selectively re-import only missing records into production (never blindly overwrite newer valid rows).

## 5. Testing Requirement
Never assume a backup is valid until a restore has been verified in a separate database environment.
