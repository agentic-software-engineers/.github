// The rules that give every issue of a repository its one status on the board, from the issue's own state alone.

// next names the open milestone due first, the one the next release ships, or null where no milestone has a due date.
function next(milestones) {
	const dated = milestones.filter((milestone) => milestone.dueOn);
	dated.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
	return dated[0]?.title ?? null;
}

// status gives an open issue its status: a ready pull request puts it in review, a draft or a linked branch in
// progress, and otherwise its milestone tells the next release from later ones.
function status(issue, nextTitle) {
	// A ready pull request waits for review.
	if (issue.pulls.some((pull) => pull.state === "OPEN" && !pull.isDraft)) return "In review";
	// A draft pull request or a linked branch means work in progress.
	if (issue.pulls.some((pull) => pull.state === "OPEN") || issue.branches.length > 0) return "In progress";
	// The milestone due first is the next release.
	if (nextTitle && issue.milestone === nextTitle) return "Ready";
	return "Backlog";
}

// changes lists, by issue number, each item whose status differs from the rules, each open issue of a person that the
// board lacks, and each item of an issue a bot opened, with the status it gets. An item of null means the issue joins
// the board first, and a status of null means the item leaves it.
export function changes({ milestones, issues, items }) {
	const nextTitle = next(milestones);
	const byIssue = new Map(items.map((item) => [item.issue.id, item]));
	const result = [];

	// Each open issue of a person gets the status of the rules, and joins the board where it is missing.
	for (const issue of issues) {
		// Issues of bots stay off the board, which the loop over the items below takes care of.
		if (issue.author === "Bot") continue;
		const item = byIssue.get(issue.id);
		const want = status(issue, nextTitle);
		// An issue the board lacks joins it.
		if (!item) result.push({ number: issue.number, content: issue.id, item: null, status: want });
		// An issue on the board takes the status of the rules.
		else if (item.status !== want) result.push({ number: issue.number, content: issue.id, item: item.id, status: want });
	}

	// Each item of a bot's issue leaves the board, and each closed issue of a person is done.
	for (const item of items) {
		const change = { number: item.issue.number, content: item.issue.id, item: item.id };
		// An issue a bot opened, such as a dependency dashboard, leaves the board.
		if (item.issue.author === "Bot") result.push({ ...change, status: null });
		// A closed issue lands in Done.
		else if (item.issue.state === "CLOSED" && item.status !== "Done") result.push({ ...change, status: "Done" });
	}

	return result.sort((a, b) => a.number - b.number);
}

// gaps names what keeps a pull request from merging: a bot's may always merge, and a person's once it closes an issue
// that carries a label, a milestone and an assignee, so the board shows its work sorted, planned and owned.
export function gaps({ author, closes }) {
	// A bot's pull request, such as a dependency update or a release, merges as it is.
	if (author === "Bot") return [];
	// A person's pull request starts from an issue.
	if (closes.length === 0) return ["closes no issue"];
	return closes.flatMap((issue) => [
		...(issue.labels.length ? [] : [`#${issue.number} has no label`]),
		...(issue.milestone ? [] : [`#${issue.number} has no milestone`]),
		...(issue.assignees.length ? [] : [`#${issue.number} has no assignee`]),
	]);
}

// closing names the open pull requests that close the issue numbered, and none where the number is a pull request's own,
// since GitHub sends the label, milestone and assignee of a pull request as an issue's event too.
export function closing(subject) {
	return subject.closedByPullRequestsReferences?.nodes ?? [];
}

// rerun picks the run to check a pull request again after its issue changed: the newest run of the workflow named,
// where it finished, and none where the newest still runs, since that one reads the issue's new state itself.
export function rerun(runs, workflow) {
	const own = runs.filter((run) => run.name === workflow);
	own.sort((a, b) => b.created_at.localeCompare(a.created_at));
	// A finished newest run checks again, and a running one already reads the new state.
	return own[0]?.status === "completed" ? own[0].id : null;
}
