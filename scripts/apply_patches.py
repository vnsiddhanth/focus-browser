#!/usr/bin/env python3
# Copyright 2026 The Focus Browser Authors
# Use of this source code is governed by the license in the LICENSE file.
"""Applies //focus/patches/*.patch to the Chromium checkout, in order.

Idempotent: a patch that is already applied (its reverse applies cleanly) is
skipped. Stops at the first patch that doesn't apply, and prints the conflict.

Usage: python3 apply_patches.py <chromium/src directory>
"""

import pathlib
import subprocess
import sys


def git_apply(src: pathlib.Path, patch: pathlib.Path, *args: str) -> bool:
  result = subprocess.run(
      ['git', '-C', str(src), 'apply', *args, str(patch)],
      capture_output=True, text=True)
  if result.returncode != 0 and '--check' not in args:
    sys.stderr.write(result.stderr)
  return result.returncode == 0


def main(argv: list[str]) -> int:
  if len(argv) != 2:
    sys.stderr.write(__doc__)
    return 2
  src = pathlib.Path(argv[1]).resolve()
  patches_dir = pathlib.Path(__file__).resolve().parent.parent / 'patches'
  patches = sorted(patches_dir.glob('*.patch'))
  for patch in patches:
    if git_apply(src, patch, '--check', '--reverse'):
      print(f'already applied: {patch.name}')
      continue
    if not git_apply(src, patch, '--3way'):
      print(f'FAILED: {patch.name} (see docs/CHROMIUM_INTEGRATION.md#rebasing)')
      return 1
    print(f'applied: {patch.name}')
  print(f'{len(patches)} patch(es) in place.')
  return 0


if __name__ == '__main__':
  sys.exit(main(sys.argv))
