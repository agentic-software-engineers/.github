#!/bin/sh
# NAME
#        repository.sh — keep a repository's live ruleset, settings and labels equal to the shared ones, its
#        description and topics equal to its own, its Dependency Dashboard pinned, its social preview set and its
#        contributing rules the shared ones
#
# SYNOPSIS
#        repository.sh check
#        repository.sh apply
#
# DESCRIPTION
#        Runs from the root of a repository. It keeps ruleset.json of this folder as the main ruleset, with
#        the required status checks of the repository's .github/repository/checks.json added, settings.json
#        as the repository's settings, and labels.json as its labels, with those of the repository's
#        .github/repository/labels.json added, the description and topics of its .github/repository/about.json,
#        and pins the Dependency Dashboard Renovate keeps open. check
#        fails where any of them differs, where the social preview is still GitHub's default, and where the
#        repository's CONTRIBUTING.md differs from the organization's. apply updates
#        all of them, deletes every label neither list names and pins the dashboard, a step for admins. The
#        social preview is an upload in the repository's settings, since GitHub offers no API for it.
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
		echo "::error file=$own::$repo: $1 not as wanted. An admin applies it with repository.sh apply:%0A$(printf '%s' "$2" | sed ':a;N;$!ba;s/\n/%0A/g')"
		return 1
	fi
	echo "$repo: $1 as wanted."
}

# dashboard prints the id of the open Dependency Dashboard and whether it is pinned, empty where Renovate keeps none.
dashboard() {
	gh api graphql -f query='query($q: String!) { search(query: $q, type: ISSUE, first: 5) { nodes { ... on Issue { id title isPinned } } } }' \
		-f q="repo:$repo is:issue is:open author:app/ase-renovate in:title Dependency Dashboard" \
		--jq '.data.search.nodes[] | select(.title == "Dependency Dashboard") | "\(.id) \(.isPinned)"'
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
		report "ruleset" "no ruleset named \"$name\" live"
		return
	fi
	report "ruleset \"$name\" ($rid)" "$(drift "$want" "$(gh api "repos/$repo/rulesets/$rid")")"
}

# check_settings names every setting that differs from settings.json. Settings compare where the API shows them, which
# it does to those who may push alone.
check_settings() {
	report "settings" "$(jq -rn --argjson want "$(cat "$shared/settings.json")" --argjson live "$(gh api "repos/$repo")" '
		$want | to_entries[] | select(.key as $k | $live | has($k)) | select($live[.key] != .value)
		| ".\(.key): \(.value) wanted, \($live[.key]) live"')"
}

# check_labels names every label that is missing, differs or is live without being wanted.
check_labels() {
	report "labels" "$(jq -rn --argjson want "$(labels)" --argjson live "$(live_labels)" '
		($live | map({(.name): .}) | add // {}) as $byName |
		($want[] | if $byName[.name] == null then "\(.name): wanted, not live"
			elif $byName[.name] != . then "\(.name): \(.color) \"\(.description)\" wanted, \($byName[.name].color) \"\($byName[.name].description)\" live"
			else empty end),
		($live[] | select(.name as $n | $want | map(.name) | index($n) | not) | "\(.name): live, not wanted")')"
}

# check_about names where the description or topics differ from the repository's .github/repository/about.json.
check_about() {
	if [ ! -f "$own/about.json" ]; then
		report "about" "no $own/about.json"
		return
	fi
	report "about" "$(jq -rn --argjson want "$(cat "$own/about.json")" --argjson topics "$(jq '.topics | sort' "$own/about.json")" --argjson live "$(gh api "repos/$repo")" '
		(if $want.description != $live.description then ".description: \($want.description) wanted, \($live.description) live" else empty end),
		(if $topics != ($live.topics | sort) then ".topics: \($topics) wanted, \($live.topics | sort) live" else empty end)')"
}

# check_dashboard names a Dependency Dashboard that is open without being pinned. A repository waiting for Renovate's
# first run has none yet, which passes.
check_dashboard() {
	set -- $(dashboard)
	if [ "${2:-true}" = false ]; then
		report "Dependency Dashboard" "open, not pinned"
		return
	fi
	echo "$repo: Dependency Dashboard pinned or not open yet."
}

# check_social_preview names a repository that still shows GitHub's default social preview. The image is an upload in
# the repository's settings, so the annotation links there.
check_social_preview() {
	custom="$(gh api graphql -f query='query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { usesCustomOpenGraphImage } }' \
		-f owner="${repo%/*}" -f name="${repo#*/}" --jq .data.repository.usesCustomOpenGraphImage)"
	if [ "$custom" = false ]; then
		echo "::error file=$own::$repo: social preview not set. An admin uploads the repository's image from artwork under https://github.com/$repo/settings (Social preview)."
		return 1
	fi
	echo "$repo: social preview set."
}

# check_contributing names a CONTRIBUTING.md that differs from the organization's one, which every repository carries
# word for word.
check_contributing() {
	if ! cmp -s CONTRIBUTING.md "$shared/../CONTRIBUTING.md"; then
		echo "::error file=CONTRIBUTING.md::$repo: CONTRIBUTING.md differs from the shared one of ${repo%/*}/.github, which it takes word for word."
		return 1
	fi
	echo "$repo: CONTRIBUTING.md is the shared one."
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

# apply_about sets the description and topics of the repository's .github/repository/about.json.
apply_about() {
	# Leave the description and topics alone where the repository keeps no about.json yet
	if [ ! -f "$own/about.json" ]; then
		echo "Left the description and topics alone, since $own/about.json is missing."
		return
	fi
	jq '{description}' "$own/about.json" | gh api -X PATCH "repos/$repo" --input - --jq '"Updated the description of \(.full_name)"'
	jq '{names: .topics}' "$own/about.json" | gh api -X PUT "repos/$repo/topics" --input - --jq '"Updated the topics: \(.names | join(", "))"'
}

# apply_dashboard pins the Dependency Dashboard where it is open without being pinned.
apply_dashboard() {
	set -- $(dashboard)
	if [ "${2:-true}" = false ]; then
		gh api graphql -f query='mutation($id: ID!) { pinIssue(input: { issueId: $id }) { issue { number } } }' -f id="$1" \
			--jq '"Pinned the Dependency Dashboard (#\(.data.pinIssue.issue.number))"'
	fi
}

# Run the command asked for
case "${1:-}" in
check)
	# Run every check, so one run names every difference
	failed=0
	check_settings || failed=1
	check_ruleset || failed=1
	check_labels || failed=1
	check_about || failed=1
	check_dashboard || failed=1
	check_social_preview || failed=1
	check_contributing || failed=1
	exit "$failed"
	;;
apply)
	gh api -X PATCH "repos/$repo" --input "$shared/settings.json" --jq '"Updated the settings of \(.full_name)"'
	apply_ruleset
	apply_labels
	apply_about
	apply_dashboard
	;;
*)
	echo "usage: repository.sh check|apply" >&2
	exit 2
	;;
esac
