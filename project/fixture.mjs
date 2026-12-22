// The example values every board test draws from: one repository with a near and a far milestone, and issues in each
// state the rules tell apart.

export const near = { title: "1.0.0", dueOn: "2000-01-01T12:00:00Z" };
export const far = { title: "2.0.0", dueOn: "2000-06-01T12:00:00Z" };
export const undated = { title: "Unplanned", dueOn: null };

export const draft = { isDraft: true, state: "OPEN", labels: [], mergeable: "MERGEABLE", createdAt: "2000-01-03T09:00:00Z" };
export const ready = { isDraft: false, state: "OPEN", labels: [], mergeable: "MERGEABLE", createdAt: "2000-01-02T09:00:00Z" };
export const approved = { ...ready, labels: ["ready"] };
export const merged = { isDraft: false, state: "MERGED", labels: [], mergeable: "UNKNOWN", createdAt: "1999-12-30T09:00:00Z" };

export const blocker = { state: "OPEN" };
export const resolved = { state: "CLOSED" };

// issue builds an open issue of a person, with no milestone, pull request or blocker unless the fields given say so.
export function issue(number, fields = {}) {
	return {
		id: `I_${number}`,
		number,
		state: "OPEN",
		author: "User",
		closedAt: null,
		milestone: null,
		pulls: [],
		blockedBy: [],
		...fields,
	};
}

// item builds the board item of the issue numbered with the status given, and its dates and its issue's fields as the
// fields given say.
export function item(number, status, { start = null, end = null, ...fields } = {}) {
	return { id: `PVTI_${number}`, status, start, end, issue: issue(number, fields) };
}

// snapshot builds a repository's state with the milestones, open issues and board items given.
export function snapshot({ milestones = [near, far, undated], issues = [], items = [] } = {}) {
	return { milestones, issues, items };
}

// closed builds an issue a pull request closes, with a label, a milestone and an assignee unless the fields given say so.
export function closed(number, fields = {}) {
	return { number, labels: ["feature"], milestone: near.title, assignees: ["octocat"], ...fields };
}
