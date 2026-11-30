#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
mkdir -p "$BACKUP_DIR"

echo "[SupplySphere] Creating PostgreSQL backup..."
docker compose exec -T postgres pg_dump -U supplysphere_user -Fc supplysphere > "$BACKUP_DIR/supplysphere_${TIMESTAMP}.dump"
echo "[SupplySphere] Backup saved to $BACKUP_DIR/supplysphere_${TIMESTAMP}.dump"

# To restore and verify:
# docker compose exec -T postgres pg_restore -U supplysphere_user -d supplysphere --clean < "$BACKUP_DIR/supplysphere_${TIMESTAMP}.dump"
