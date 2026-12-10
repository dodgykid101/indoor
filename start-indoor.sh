#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo 'First run: install Python 3.10 to 3.12, then run python3 setup.py'
  exit 1
fi
exec .venv/bin/python run.py "$@"
