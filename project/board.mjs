// The rules that give every issue of a repository its one status and its dates on the board, from the issue's own
// state, its pull requests and the issues that block it.

// next names the open milestone due first, the one the next release ships, or null where no milestone has a due date.
function next(milestones) {
	const dated = milestones.filter((milestone) => milestone.dueOn);
	dated.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
	return dated[0]?.title ?? null;
}

// status gives an issue its status: a closed issue is done, an open pull request tells the stage of its work, and
// otherwise its milestone and its blockers tell the next release from later ones.
function status(issue, nextTitle) {
	// A closed issue is done.
	if (issue.state === "CLOSED") return "Done";
	const open = issue.pulls.filter((pull) => pull.state === "OPEN");
	const ready = open.filter((pull) => !pull.isDraft);
	// A reviewed pull request that merges cleanly waits for its merge.
	if (ready.some((pull) => pull.labels.includes("ready") && pull.mergeable === "MERGEABLE")) return "Ready to merge";
	// A ready pull request waits for review.
	if (ready.length > 0) return "In review";
	// A draft pull request means work in progress.
	if (open.length > 0) return "In Progress";
	// The milestone due first is the next release.
	if (nextTitle && issue.milestone?.title === nextTitle) {
		// An open issue that blocks it holds it back.
		if (issue.blockedBy.some((blocker) => blocker.state === "OPEN")) return "Blocked";
		return "Todo";
	}
	return "Backlog";
}

// day gives the day in UTC of a timestamp, in the form the board's date fields hold.
function day(timestamp) {
	return new Date(timestamp).toISOString().slice(0, 10);
}

// dates gives an issue its start, the day its first pull request opened, and its end, the day it closed or else the
// day its milestone is due. A date the issue does not tell yet is null.
function dates(issue) {
	const opened = issue.pulls.map((pull) => Date.parse(pull.createdAt));
	return {
		start: opened.length > 0 ? day(Math.min(...opened)) : null,
		end: issue.closedAt ? day(issue.closedAt) : issue.milestone?.dueOn ? day(issue.milestone.dueOn) : null,
	};
}

// compare gives the change that brings the item of an issue, or a new one where item is null, to its status and dates,
// or null where it follows the rules. A date the rules leave open keeps the value a person set.
function compare(issue, item, nextTitle) {
	const want = { status: status(issue, nextTitle), ...dates(issue) };
	const change = { number: issue.number, content: issue.id, item: item?.id ?? null };
	// A new item takes its status, and an item on the board takes it where it differs.
	if (!item || item.status !== want.status) change.status = want.status;
	// Each date the rules tell is written where it differs.
	for (const field of ["start", "end"]) {
		if (want[field] && want[field] !== item?.[field]) change[field] = want[field];
	}
	return Object.keys(change).length > 3 ? change : null;
}

// changes lists, by issue number, each item whose status or dates differ from the rules, each open issue of a person
// that the board lacks, and each item of an issue a bot opened. A change names the fields it sets: status, start and
// end. An item of null means the issue joins the board first, and a status of null means the item leaves it.
export function changes({ milestones, issues, items }) {
	const nextTitle = next(milestones);
	const byIssue = new Map(items.map((item) => [item.issue.id, item]));
	const result = [];

	// Each open issue of a person follows the rules, and joins the board where it is missing.
	for (const issue of issues) {
		// Issues of bots stay off the board, which the loop over the items below takes care of.
		if (issue.author === "Bot") continue;
		const change = compare(issue, byIssue.get(issue.id) ?? null, nextTitle);
		// An issue that differs from the rules changes.
		if (change) result.push(change);
	}

	// Each item of a bot's issue leaves the board, and each closed issue of a person follows the rules.
	for (const item of items) {
		// An issue a bot opened, such as a dependency dashboard, leaves the board.
		if (item.issue.author === "Bot") {
			result.push({ number: item.issue.number, content: item.issue.id, item: item.id, status: null });
			continue;
		}
		// A closed issue lands in Done with its dates.
		if (item.issue.state === "CLOSED") {
			const change = compare(item.issue, item, nextTitle);
			// A closed issue that differs from the rules changes.
			if (change) result.push(change);
		}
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
