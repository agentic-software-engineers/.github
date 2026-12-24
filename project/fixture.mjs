// The example values every board test draws from: one repository with a near and a far milestone, and issues in each
// state the rules tell apart.

export const near = { title: "1.0.0", dueOn: "2000-01-01T00:00:00Z" };
export const far = { title: "2.0.0", dueOn: "2000-06-01T00:00:00Z" };
export const undated = { title: "Unplanned", dueOn: null };

export const draft = { isDraft: true, state: "OPEN" };
export const ready = { isDraft: false, state: "OPEN" };

export const branch = "feature/example";

// issue builds an open issue of a person, with no milestone, no linked branch and no pull request unless the fields
// given say so.
export function issue(number, fields = {}) {
	return { id: `I_${number}`, number, author: "User", milestone: null, branches: [], pulls: [], ...fields };
}

// item builds the board item of the issue numbered, with the status, issue state and author kind given.
export function item(number, status, state = "OPEN", author = "User") {
	return { id: `PVTI_${number}`, status, issue: { id: `I_${number}`, number, state, author } };
}

// snapshot builds a repository's state with the milestones, open issues and board items given.
export function snapshot({ milestones = [near, far, undated], issues = [], items = [] } = {}) {
	return { milestones, issues, items };
}

// closed builds an issue a pull request closes, with a label, a milestone and an assignee unless the fields given say so.
export function closed(number, fields = {}) {
	return { number, labels: ["feature"], milestone: near.title, assignees: ["example"], ...fields };
}
