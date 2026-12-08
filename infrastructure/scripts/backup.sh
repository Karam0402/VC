#!/usr/bin/env bash
# Logical backup of the ERP database (in addition to the automatic RDS snapshots).
#   DATABASE_URL=postgresql://... ./backup.sh [output-dir]
# Writes erp-YYYYMMDD-HHMM.dump (pg_dump custom format, compressed) and a .sha256 next to it.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"
OUT_DIR=${1:-.}
STAMP=$(TZ=Asia/Kolkata date +%Y%m%d-%H%M)
FILE="$OUT_DIR/erp-$STAMP.dump"
URL=${DATABASE_URL%%\?*} # pg_dump doesn't understand Prisma's ?schema= parameter
mkdir -p "$OUT_DIR"
pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$FILE" "$URL"
sha256sum "$FILE" > "$FILE.sha256"
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"
