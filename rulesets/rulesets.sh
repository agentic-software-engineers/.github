#!/bin/sh
# NAME
#        rulesets.sh — keep a repository's live main ruleset and settings equal to the shared ones
#
# SYNOPSIS
#        rulesets.sh check
#        rulesets.sh apply
#
# DESCRIPTION
#        Runs from the root of a repository. The ruleset it keeps is main.json of this folder, with the
#        required status checks of the repository's .github/rulesets/checks.json added, and the settings it
#        keeps are repository.json of this folder. check fails where the live ruleset is missing or either
#        differs. apply creates or updates both, a step for admins.
#
# SEE ALSO
#        main.json, repository.json, ../.github/workflows/rulesets.yaml
set -eu

repo="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
base="$(dirname "$0")/main.json"
settings="$(dirname "$0")/repository.json"
checks=".github/rulesets/checks.json"

# ruleset prints the shared ruleset with the repository's own checks added, sorted by context.
ruleset() {
	jq --slurpfile own "$checks" '
		(.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks) |=
			(. + $own[0] | unique_by(.context))' "$base"
}

# drift prints how a live ruleset differs from the wanted one: every wanted value must equal the live one, while the
# live ruleset may hold fields left out here, such as its id. Rules compare by type, and a live rule the wanted one
# lacks is a difference too. The bypass actors compare where the API shows them, which it does to admins alone.
drift() {
	jq -rn --argjson want "$1" --argjson live "$2" '
		def diff($path; $w; $l):
			if ($w | type) == "object" then
				$w | keys[] as $k | diff("\($path).\($k)"; $w[$k]; ($l // {})[$k])
			elif ($w | type) == "array" then
				if ($l | type) != "array" or ($w | length) != ($l | length) then "\($path): \($w) wanted, \($l) live"
				else range($w | length) as $i | diff("\($path)[\($i)]"; $w[$i]; $l[$i]) end
			elif $w != $l then "\($path): \($w) wanted, \($l) live"
			else empty end;
		($want | del(.rules, .bypass_actors)) as $top | diff(""; $top; $live),
		(if $live.bypass_actors == null then empty else diff(".bypass_actors"; $want.bypass_actors; $live.bypass_actors) end),
		(($live.rules // []) | map({(.type): .}) | add // {}) as $byType |
		($want.rules[] | if $byType[.type] == null then ".rules.\(.type): wanted, not live" else diff(".rules.\(.type)"; .; $byType[.type]) end),
		(($live.rules // [])[] | select(.type as $t | $want.rules | map(.type) | index($t) | not)
			| ".rules.\(.type): live, not wanted")'
}

# id prints the id of the repository's own ruleset of the name given, empty where it lacks one.
id() {
	gh api "repos/$repo/rulesets?includes_parents=false&per_page=100" --jq ".[] | select(.name == \"$1\") | .id"
}

# check_settings names every setting that differs from repository.json, and fails where one does.
check_settings() {
	diffs="$(jq -rn --argjson want "$(cat "$settings")" --argjson live "$(gh api "repos/$repo")" '
		$want | to_entries[] | select($live[.key] != .value) | ".\(.key): \(.value) wanted, \($live[.key]) live"')"
	# Name every setting that drifted
	if [ -n "$diffs" ]; then
		echo "::error file=$checks::The settings of $repo differ from the shared ones. An admin applies them with rulesets.sh apply:%0A$(printf '%s' "$diffs" | sed ':a;N;$!ba;s/\n/%0A/g')"
		return 1
	fi
	echo "The settings of $repo match the shared ones."
}

# check_ruleset names how the live ruleset differs from the wanted one, and fails where it does.
check_ruleset() {
	want="$(ruleset)"
	name="$(printf '%s' "$want" | jq -r .name)"
	rid="$(id "$name")"
	# Name a ruleset still waiting to be applied
	if [ -z "$rid" ]; then
		echo "::error file=$checks::$repo has no ruleset named \"$name\". An admin applies it with rulesets.sh apply."
		return 1
	fi
	diffs="$(drift "$want" "$(gh api "repos/$repo/rulesets/$rid")")"
	# Name every difference of a ruleset that drifted
	if [ -n "$diffs" ]; then
		echo "::error file=$checks::The ruleset \"$name\" ($rid) differs from the shared one. An admin applies it with rulesets.sh apply:%0A$(printf '%s' "$diffs" | sed ':a;N;$!ba;s/\n/%0A/g')"
		return 1
	fi
	echo "The ruleset \"$name\" ($rid) matches the shared one."
}

# apply updates the settings and creates or updates the live ruleset, which takes an admin of the repository.
apply() {
	gh api -X PATCH "repos/$repo" --input "$settings" --jq '"Updated the settings of \(.full_name)"'
	want="$(ruleset)"
	rid="$(id "$(printf '%s' "$want" | jq -r .name)")"
	# Create a ruleset the repository lacks, and update one it holds
	if [ -z "$rid" ]; then
		printf '%s' "$want" | gh api -X POST "repos/$repo/rulesets" --input - --jq '"Created \(.name) (\(.id)) on '"$repo"'"'
	else
		printf '%s' "$want" | gh api -X PUT "repos/$repo/rulesets/$rid" --input - --jq '"Updated \(.name) (\(.id)) on '"$repo"'"'
	fi
}

# Run the command asked for
case "${1:-}" in
check)
	# Run both checks, so one run names every difference
	failed=0
	check_settings || failed=1
	check_ruleset || failed=1
	exit "$failed"
	;;
apply) apply ;;
*)
	echo "usage: rulesets.sh check|apply" >&2
	exit 2
	;;
esac
