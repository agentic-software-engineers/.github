import assert from "node:assert/strict";
import { test } from "node:test";

import { changes, gaps } from "./board.mjs";
import { approved, blocker, closed, draft, far, issue, item, merged, near, ready, resolved, snapshot, undated } from "./fixture.mjs";

// An open issue in the milestone due first is planned for the next release, and ends when that milestone is due.
test("issue in the milestone due first is Todo", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near })], items: [item(1, "Backlog")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Todo", end: "2000-01-01" }]);
});

// An open issue in a milestone due later waits in the backlog, and ends when its milestone is due.
test("issue in a later milestone is Backlog", () => {
	const state = snapshot({ issues: [issue(1, { milestone: far })], items: [item(1, "Todo")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog", end: "2000-06-01" }]);
});

// An open issue without a milestone waits in the backlog.
test("issue without a milestone is Backlog", () => {
	const state = snapshot({ issues: [issue(1)], items: [item(1, "Todo")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog" }]);
});

// A milestone without a due date keeps its issues in the backlog, even as the only one.
test("issue in an undated milestone is Backlog", () => {
	const state = snapshot({
		milestones: [undated],
		issues: [issue(1, { milestone: undated })],
		items: [item(1, "Todo")],
	});

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog" }]);
});

// An open issue that a draft pull request closes is in progress, and starts when that pull request opened.
test("issue with a draft pull request is In Progress", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [draft] })], items: [item(1, "Backlog")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In Progress", start: "2000-01-03" }]);
});

// A draft pull request stays in progress, even with the ready label.
test("issue with a labeled draft pull request is In Progress", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [{ ...draft, labels: ["ready"] }] })], items: [item(1, "Backlog")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In Progress", start: "2000-01-03" }]);
});

// An open issue that a ready pull request closes is in review, whatever drafts it has besides.
test("issue with a ready pull request is In review", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [draft, ready] })], items: [item(1, "Todo")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In review", start: "2000-01-02" }]);
});

// An open issue whose ready pull request carries the ready label and merges cleanly is ready to merge.
test("issue with an approved mergeable pull request is Ready to merge", () => {
	const state = snapshot({ issues: [issue(1, { pulls: [approved] })], items: [item(1, "In review")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Ready to merge", start: "2000-01-02" }]);
});

// An approved pull request with conflicts goes back to review.
test("issue with an approved conflicting pull request is In review", () => {
	const pull = { ...approved, mergeable: "CONFLICTING" };
	const state = snapshot({ issues: [issue(1, { pulls: [pull] })], items: [item(1, "Ready to merge")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In review", start: "2000-01-02" }]);
});

// An approved pull request whose mergeability GitHub still computes stays in review until a later event tells.
test("issue with an approved pull request of unknown mergeability is In review", () => {
	const pull = { ...approved, mergeable: "UNKNOWN" };
	const state = snapshot({ issues: [issue(1, { pulls: [pull] })], items: [item(1, "Todo")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "In review", start: "2000-01-02" }]);
});

// An open issue of the next release that an open issue blocks waits as blocked.
test("issue in the milestone due first with an open blocker is Blocked", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near, blockedBy: [resolved, blocker] })], items: [item(1, "Todo")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Blocked", end: "2000-01-01" }]);
});

// An open issue of the next release whose blockers are all closed is ready to start.
test("issue in the milestone due first with closed blockers is Todo", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near, blockedBy: [resolved] })], items: [item(1, "Blocked")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Todo", end: "2000-01-01" }]);
});

// An open issue of a later release waits in the backlog, whatever blocks it.
test("issue in a later milestone with an open blocker is Backlog", () => {
	const state = snapshot({ issues: [issue(1, { milestone: far, blockedBy: [blocker] })], items: [item(1, "Blocked")] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Backlog", end: "2000-06-01" }]);
});

// Work under way counts before blockers, so an open pull request shows its stage.
test("issue with a draft pull request and an open blocker is In Progress", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near, pulls: [draft], blockedBy: [blocker] })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: null, status: "In Progress", start: "2000-01-03", end: "2000-01-01" }]);
});

// A closed issue on the board is done.
test("closed issue is Done", () => {
	const state = snapshot({ items: [item(1, "In review", { state: "CLOSED" })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: "Done" }]);
});

// A closed issue starts when its first pull request opened and ends on the day it closed.
test("closed issue takes its start from its first pull request and its end from its close", () => {
	const fields = { state: "CLOSED", closedAt: "2000-02-01T10:00:00Z", pulls: [ready, merged] };
	const state = snapshot({ items: [item(1, "Done", fields)] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", start: "1999-12-30", end: "2000-02-01" }]);
});

// Dates count in UTC, so a timestamp with an offset lands on its UTC day.
test("dates are days in UTC", () => {
	const fields = { state: "CLOSED", closedAt: "2000-02-01T22:00:00-05:00" };
	const state = snapshot({ items: [item(1, "Done", fields)] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", end: "2000-02-02" }]);
});

// A date that differs changes on its own, while the status that follows the rules stays.
test("item with an outdated end changes its end alone", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near })], items: [item(1, "Todo", { end: "1999-01-01" })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", end: "2000-01-01" }]);
});

// A date the rules cannot tell keeps the value a person set by hand.
test("item keeps the dates the rules leave open", () => {
	const state = snapshot({ issues: [issue(1)], items: [item(1, "Backlog", { start: "1999-01-01", end: "1999-02-01" })] });

	const got = changes(state);

	assert.deepEqual(got, []);
});

// An open issue of a person that the board lacks joins it with its status.
test("issue missing from the board is added", () => {
	const state = snapshot({ issues: [issue(1, { milestone: near })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: null, status: "Todo", end: "2000-01-01" }]);
});

// An open issue a bot opened, such as a dependency dashboard, stays off the board.
test("issue of a bot stays off the board", () => {
	const state = snapshot({ issues: [issue(1, { author: "Bot" })] });

	const got = changes(state);

	assert.deepEqual(got, []);
});

// An item of an issue a bot opened leaves the board, whatever its status.
test("item of a bot issue is removed", () => {
	const state = snapshot({ issues: [issue(1, { author: "Bot" })], items: [item(1, "Backlog", { author: "Bot" })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: null }]);
});

// A closed issue a bot opened leaves the board too, rather than landing in Done.
test("closed item of a bot issue is removed", () => {
	const state = snapshot({ items: [item(1, "Done", { state: "CLOSED", author: "Bot" })] });

	const got = changes(state);

	assert.deepEqual(got, [{ number: 1, content: "I_1", item: "PVTI_1", status: null }]);
});

// Items whose status and dates already follow the rules need no change.
test("board that follows the rules has no changes", () => {
	const state = snapshot({
		issues: [issue(1, { milestone: near }), issue(2)],
		items: [
			item(1, "Todo", { end: "2000-01-01" }),
			item(2, "Backlog"),
			item(3, "Done", { state: "CLOSED", closedAt: "2000-02-01T10:00:00Z", end: "2000-02-01" }),
		],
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
