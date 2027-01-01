import assert from "node:assert/strict";
import { test } from "node:test";

import { changes, closing, gaps, rerun } from "./board.mjs";
import { branch, closed, draft, far, issue, item, near, ready, snapshot, undated } from "./fixture.mjs";

// An open issue in the milestone due first is planned for the next release.
test("issue in the milestone due first is Ready", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near.title })], items: [item(1, "Backlog")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Ready" }]);
});

// An open issue in a milestone due later waits in the backlog.
test("issue in a later milestone is Backlog", () => {
	const state = snapshot({ issues: [issue(1, { milestone: far.title })], items: [item(1, "Ready")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog" }]);
});

// An open issue without a milestone waits in the backlog.
test("issue without a milestone is Backlog", () => {
	const state = snapshot({ issues: [issue(1)], items: [item(1, "Ready")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog" }]);
});

// A milestone without a due date keeps its issues in the backlog, even as the only one.
test("issue in an undated milestone is Backlog", () => {
	const state = snapshot({
		milestones: [undated],
		issues: [issue(1, { milestone: undated.title })],
		items: [item(1, "Ready")],
	});

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog" }]);
});

// An open issue that a draft pull request closes is in progress.
test("issue with a draft pull request is In progress", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [draft] })], items: [item(1, "Backlog")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In progress" }]);
});

// An open issue that a ready pull request closes is in review, whatever drafts it has besides.
test("issue with a ready pull request is In review", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [draft, ready] })], items: [item(1, "Ready")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In review" }]);
});

// An open issue with a linked branch and no pull request yet is in progress.
test("issue with a linked branch is In progress", () => {
	const state = snapshot({
		issues: [issue(1, { milestone: near.title, branches: [branch] })],
		items: [item(1, "Ready")],
	});

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In progress" }]);
});

// An open issue with a linked branch and a ready pull request is in review.
test("issue with a linked branch and a ready pull request is In review", () => {
	const state = snapshot({
		issues: [issue(1, { branches: [branch], pulls: [ready] })],
		items: [item(1, "In progress")],
	});

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In review" }]);
});

// An open issue whose linked branch is gone takes its status from its milestone again.
test("issue without a linked branch follows its milestone", () => {
	const state = snapshot({
		issues: [issue(1, { milestone: near.title, branches: [] })],
		items: [item(1, "In progress")],
	});

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Ready" }]);
});

// A closed issue on the board is done.
test("closed issue is Done", () => {
	const state = snapshot({ items: [item(1, "In review", "CLOSED")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Done" }]);
});

// An open issue of a person that the board lacks joins it with its status.
test("issue missing from the board is added", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near.title })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: null, status: "Ready" }]);
});

// An open issue a bot opened, such as a dependency dashboard, stays off the board.
test("issue of a bot stays off the board", () => {
	const state = snapshot({ issues: [issue(1, { author: "Bot" })] });

	const got = changes(state);

	assert.deepEqual(got, []);
});

// An item of an issue a bot opened leaves the board, whatever its status.
test("item of a bot issue is removed", () => {
	const state = snapshot({ issues: [issue(1, { author: "Bot" })], items: [item(1, "Backlog", "OPEN", "Bot")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: null }]);
});

// A closed issue a bot opened leaves the board too, rather than landing in Done.
test("closed item of a bot issue is removed", () => {
	const state = snapshot({ items: [item(1, "Done", "CLOSED", "Bot")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: null }]);
});

// Items whose status already follows the rules need no change.
test("board that follows the rules has no changes", () => {
	const state = snapshot({
		issues: [issue(1, { milestone: near.title }), issue(2)],
		items: [item(1, "Ready"), item(2, "Backlog"), item(3, "Done", "CLOSED")],
	});

	const got = changes(state);

	assert.deepEqual(got, []);
});

// Changes come in the order of the issue numbers, so the run summary reads in order.
test("changes are sorted by issue number", () => {
	const state = snapshot({ issues: [issue(2), issue(1)] });

	const got = changes(state);

	assert.deepEqual(
		got.map((change) => change.number),
		[1, 2],
	);
});

// A pull request of a person that closes a sorted, planned and owned issue may merge.
test("pull request closing a complete issue has no gaps", () => {
	const pull = { author: "User", closes: [closed(7)] };

	const got = gaps(pull);

	assert.deepEqual(got, []);
});

// A pull request of a person that closes no issue may not merge, as the board would not see its work.
test("pull request of a person without an issue has a gap", () => {
	const pull = { author: "User", closes: [] };

	const got = gaps(pull);

	assert.deepEqual(got, ["closes no issue"]);
});

// Each issue a pull request closes carries a label, a milestone and an assignee, and every missing one is named.
test("issue without label, milestone and assignee names all three", () => {
	const pull = { author: "User", closes: [closed(7, { labels: [], milestone: null, assignees: [] })] };

	const got = gaps(pull);

	assert.deepEqual(got, ["#7 has no label", "#7 has no milestone", "#7 has no assignee"]);
});

// A pull request of a bot, such as a dependency update or a release, may merge without an issue.
test("pull request of a bot has no gaps", () => {
	const pull = { author: "Bot", closes: [] };

	const got = gaps(pull);

	assert.deepEqual(got, []);
});

// An issue that changed names the open pull requests that close it.
test("issue names the pull requests that close it", () => {
	const pull = { number: 2, headRefOid: "example" };
	const subject = { closedByPullRequestsReferences: { nodes: [pull] } };

	const got = closing(subject);

	assert.deepEqual(got, [pull]);
});

// A pull request's own label, milestone or assignee arrives as an issue's event too, and closes through no other.
test("pull request names no pull requests that close it", () => {
	const subject = {};

	const got = closing(subject);

	assert.deepEqual(got, []);
});

// A change to an issue checks each pull request that closes it again, through the newest finished run of the caller's
// workflow on that pull request's head.
test("newest finished run of the workflow is the one to run again", () => {
	const runs = [
		{ id: 1, name: "Board", status: "completed", created_at: "2000-01-01T00:00:00Z" },
		{ id: 2, name: "Board", status: "completed", created_at: "2000-01-02T00:00:00Z" },
		{ id: 3, name: "Lint commits", status: "completed", created_at: "2000-01-03T00:00:00Z" },
	];

	const got = rerun(runs, "Board");

	assert.equal(got, 2);
});

// A run still going reads the issue's new state itself, so nothing runs again.
test("a running run of the workflow needs no second run", () => {
	const runs = [
		{ id: 1, name: "Board", status: "completed", created_at: "2000-01-01T00:00:00Z" },
		{ id: 2, name: "Board", status: "in_progress", created_at: "2000-01-02T00:00:00Z" },
	];

	const got = rerun(runs, "Board");

	assert.equal(got, null);
});
