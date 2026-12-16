#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Sao lưu ngay (ngoài lịch hằng ngày): chép một bản carwash.db nhất quán vào thư mục backup/.
# Dùng: cd /opt/carwash-holoai && ./backup-now.sh
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T app node -e "
const { DatabaseSync } = require('node:sqlite');
const f = '/backup/carwash-' + new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-thu-cong.db';
const db = new DatabaseSync('/data/carwash.db');
db.exec(\"PRAGMA busy_timeout = 5000\");
db.exec(\"VACUUM INTO '\" + f + \"'\");
db.close();
console.log('Đã sao lưu: ' + f.replace('/backup/', 'backup/'));
"
