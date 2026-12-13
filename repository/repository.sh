#!/bin/sh
# NAME
#        repository.sh — keep a repository's live ruleset, settings and labels equal to the shared ones
#
# SYNOPSIS
#        repository.sh check
#        repository.sh apply
#
# DESCRIPTION
#        Runs from the root of a repository. It keeps ruleset.json of this folder as the main ruleset, with
#        the required status checks of the repository's .github/repository/checks.json added, settings.json
#        as the repository's settings, and labels.json as its labels, with those of the repository's
#        .github/repository/labels.json added. check fails where any of them differs. apply updates all of
#        them and deletes every label neither list names, a step for admins.
#
# SEE ALSO
#        ruleset.json, settings.json, labels.json, ../.github/workflows/repository.yaml
set -eu

repo="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
shared="$(dirname "$0")"
own=".github/repository"

# own_list prints the repository's own list of the name given, an empty one where it keeps none.
own_list() {
	if [ -f "$own/$1" ]; then cat "$own/$1"; else echo '[]'; fi
}

# ruleset prints the shared ruleset with the repository's own checks added, sorted by context.
ruleset() {
	jq --argjson own "$(own_list checks.json)" '
		(.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks) |=
			(. + $own | unique_by(.context))' "$shared/ruleset.json"
}

# labels prints the shared labels with the repository's own added, sorted by name.
labels() {
	jq --argjson own "$(own_list labels.json)" '. + $own | unique_by(.name)' "$shared/labels.json"
}

# live_labels prints the repository's live labels in the shape of labels.json.
live_labels() {
	gh api --paginate "repos/$repo/labels?per_page=100" --jq '.[] | {name, color, description: (.description // "")}' |
		jq -s 'unique_by(.name)'
}

# report prints the differences given as one annotation that names the step fixing them, and fails where there are any.
report() {
	if [ -n "$2" ]; then
		echo "::error file=$own::$1 of $repo differ from the shared ones. An admin applies them with repository.sh apply:%0A$(printf '%s' "$2" | sed ':a;N;$!ba;s/\n/%0A/g')"
		return 1
	fi
	echo "$1 of $repo match the shared ones."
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

# check_ruleset names how the live ruleset differs from the wanted one.
check_ruleset() {
	want="$(ruleset)"
	name="$(printf '%s' "$want" | jq -r .name)"
	rid="$(id "$name")"
	# Name a ruleset still waiting to be applied
	if [ -z "$rid" ]; then
		report "The ruleset" "no ruleset named \"$name\" live"
		return
	fi
	report "The ruleset \"$name\" ($rid)" "$(drift "$want" "$(gh api "repos/$repo/rulesets/$rid")")"
}

# check_settings names every setting that differs from settings.json. Settings compare where the API shows them, which
# it does to those who may push alone.
check_settings() {
	report "The settings" "$(jq -rn --argjson want "$(cat "$shared/settings.json")" --argjson live "$(gh api "repos/$repo")" '
		$want | to_entries[] | select(.key as $k | $live | has($k)) | select($live[.key] != .value)
		| ".\(.key): \(.value) wanted, \($live[.key]) live"')"
}

# check_labels names every label that is missing, differs or is live without being wanted.
check_labels() {
	report "The labels" "$(jq -rn --argjson want "$(labels)" --argjson live "$(live_labels)" '
		($live | map({(.name): .}) | add // {}) as $byName |
		($want[] | if $byName[.name] == null then "\(.name): wanted, not live"
			elif $byName[.name] != . then "\(.name): \(.color) \"\(.description)\" wanted, \($byName[.name].color) \"\($byName[.name].description)\" live"
			else empty end),
		($live[] | select(.name as $n | $want | map(.name) | index($n) | not) | "\(.name): live, not wanted")')"
}

# apply_ruleset creates or updates the live ruleset.
apply_ruleset() {
	want="$(ruleset)"
	rid="$(id "$(printf '%s' "$want" | jq -r .name)")"
	# Create a ruleset the repository lacks, and update one it holds
	if [ -z "$rid" ]; then
		printf '%s' "$want" | gh api -X POST "repos/$repo/rulesets" --input - --jq '"Created the ruleset \(.name) (\(.id))"'
	else
		printf '%s' "$want" | gh api -X PUT "repos/$repo/rulesets/$rid" --input - --jq '"Updated the ruleset \(.name) (\(.id))"'
	fi
}

# apply_labels creates or updates every wanted label and deletes every other one.
apply_labels() {
	want="$(labels)"
	live="$(live_labels)"
	# Create or update every wanted label that differs
	printf '%s' "$want" | jq -c --argjson live "$live" '.[] | select(. as $w | $live | index($w) | not)' | while read -r label; do
		name="$(printf '%s' "$label" | jq -r .name)"
		if printf '%s' "$live" | jq -e --arg n "$name" 'map(.name) | index($n)' >/dev/null; then
			printf '%s' "$label" | gh api -X PATCH "repos/$repo/labels/$(printf '%s' "$name" | jq -sRr @uri)" --input - --jq '"Updated the label \(.name)"'
		else
			printf '%s' "$label" | gh api -X POST "repos/$repo/labels" --input - --jq '"Created the label \(.name)"'
		fi
	done
	# Delete every live label neither list names
	printf '%s' "$live" | jq -r --argjson want "$want" '.[].name | select(. as $n | $want | map(.name) | index($n) | not)' | while read -r name; do
		gh api -X DELETE "repos/$repo/labels/$(printf '%s' "$name" | jq -sRr @uri)"
		echo "Deleted the label $name"
	done
}

# Run the command asked for
case "${1:-}" in
check)
	# Run every check, so one run names every difference
	failed=0
	check_settings || failed=1
	check_ruleset || failed=1
	check_labels || failed=1
	exit "$failed"
	;;
apply)
	gh api -X PATCH "repos/$repo" --input "$shared/settings.json" --jq '"Updated the settings of \(.full_name)"'
	apply_ruleset
	apply_labels
	;;
*)
	echo "usage: repository.sh check|apply" >&2
	exit 2
	;;
esac
