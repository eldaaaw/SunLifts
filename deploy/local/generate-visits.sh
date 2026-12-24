#!/usr/bin/env bash
# SQL routine uses Asia/Riyadh regardless of the host timezone.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
dbpsql -d elevator -c 'select generate_monthly_visits();'
