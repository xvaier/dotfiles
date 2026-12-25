#!/bin/sh
# Runs every test in its own process, six at a time.
cd "$(dirname "$0")" || exit 1
grep -o 'def test_[a-z_]*' test_wt_stack.py | sed 's/def /Stack./' | xargs -P 6 -n 1 sh -c '
  out=$(/usr/bin/python3 test_wt_stack.py "$1" 2>&1) && echo "ok    $1" || { echo "FAIL  $1"; echo "$out"; exit 1; }' _
