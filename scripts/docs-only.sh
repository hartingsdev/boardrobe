#!/usr/bin/env bash
# Prints “true” if a push needs no tests because only Markdown differs, otherwise “false”. In doubt “false”.
# Used by .github/workflows/image.yml.
#
#   scripts/docs-only.sh <branch> <commit before the push>
#
# On main the push itself counts. On any other branch everything counts that differs from main, not only the last
# push: otherwise a change to Markdown on top of code whose tests are red or were cancelled would make the commit green.
set -euo pipefail
branch="$1"
before="${2:-}"

if [ "$branch" = main ]; then
	base="$(git rev-parse --verify --quiet "$before^{commit}" || true)"
else
	base="$(git merge-base refs/remotes/origin/main HEAD 2> /dev/null || true)"
	# A commit that is already on main: there is nothing to compare, and nothing says that its tests were green.
	if [ "$base" = "$(git rev-parse HEAD)" ]; then base=''; fi
fi

# Markdown under src/ and static/ goes into the build, THIRD-PARTY-NOTICES.md into the image: that is code.
# Without renames, so that a file renamed to .md counts as deleted.
if [ -n "$base" ] &&
	git diff --quiet --no-renames "$base" HEAD -- . ':(exclude)*.md' &&
	git diff --quiet "$base" HEAD -- src static THIRD-PARTY-NOTICES.md; then
	echo true
else
	echo false
fi
