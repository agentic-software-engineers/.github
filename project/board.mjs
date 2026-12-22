// The rules that give every issue of a repository its one status on the board, from the issue's own state alone.

// next names the open milestone due first, the one the next release ships, or null where no milestone has a due date.
function next(milestones) {
	const dated = milestones.filter((milestone) => milestone.dueOn);
	dated.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
	return dated[0]?.title ?? null;
}

// status gives an open issue its status: a ready pull request puts it in review, a draft in progress, and otherwise its
// milestone tells the next release from later ones.
function status(issue, nextTitle) {
	// A ready pull request waits for review.
	if (issue.pulls.some((pull) => pull.state === "OPEN" && !pull.isDraft)) return "In review";
	// A draft pull request means work in progress.
	if (issue.pulls.some((pull) => pull.state === "OPEN")) return "In Progress";
	// The milestone due first is the next release.
	if (nextTitle && issue.milestone === nextTitle) return "Todo";
	return "Backlog";
}

// changes lists, by issue number, each item whose status differs from the rules and each open issue of a person that
// the board lacks, with the status it gets. An item of null means the issue joins the board first.
export function changes({ milestones, issues, items }) {
	const nextTitle = next(milestones);
	const byIssue = new Map(items.map((item) => [item.issue.id, item]));
	const result = [];

	// Each open issue gets the status of the rules, and joins the board where a person opened it.
	for (const issue of issues) {
		const item = byIssue.get(issue.id);
		const want = status(issue, nextTitle);
		// An issue the board lacks joins it where a person opened it.
		if (!item && issue.author !== "Bot") result.push({ number: issue.number, content: issue.id, item: null, status: want });
		// An issue on the board takes the status of the rules.
		if (item && item.status !== want) result.push({ number: issue.number, content: issue.id, item: item.id, status: want });
	}

	// Each closed issue on the board is done.
	for (const item of items) {
		// A closed issue lands in Done.
		if (item.issue.state === "CLOSED" && item.status !== "Done") {
			result.push({ number: item.issue.number, content: item.issue.id, item: item.id, status: "Done" });
		}
	}

	return result.sort((a, b) => a.number - b.number);
}
