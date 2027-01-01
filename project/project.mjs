// NAME
//        project.mjs — keep the organization's project board equal to the state of the issues of the repositories named
//
// SYNOPSIS
//        node project.mjs check owner/repository...
//        node project.mjs sync owner/repository...
//        node project.mjs link owner/repository number
//        node project.mjs recheck owner/repository issue workflow
//
// DESCRIPTION
//        Reads each repository's open milestones, its open issues with their linked branches and the pull requests
//        that close them, and the board's items of that repository. It then adds every open issue of a person the
//        board lacks, takes every issue of a bot off it, and sets every status by the rules of board.mjs, the board's
//        only writer. The token in GH_TOKEN reads the repositories and writes the project, and PROJECT names the board
//        as owner/number. Each change goes to standard output and, in a workflow, to the run summary. check lists the
//        changes and writes nothing. link passes where the pull request numbered may merge by the rules of board.mjs:
//        unless a bot opened it, it closes an issue that carries a label, a milestone and an assignee. It fails naming
//        each gap otherwise. recheck runs the newest finished run of the workflow named again on each open pull
//        request that closes the issue numbered, so a label, milestone or assignee added to the issue clears its pull
//        requests' check.
//
// SEE ALSO
//        board.mjs, ../.github/workflows/project.yaml

import { appendFileSync } from "node:fs";

import { changes, closing, gaps, rerun } from "./board.mjs";

const api = "https://api.github.com/graphql";

// graphql sends one query with its variables and gives its data, failing on any error the API reports.
async function graphql(query, variables) {
	const response = await fetch(api, {
		method: "POST",
		headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, "content-type": "application/json" },
		body: JSON.stringify({ query, variables }),
	});
	const body = await response.json();
	// A failed request or a reported error stops the run with the API's words.
	if (!response.ok || body.errors) throw new Error(`GitHub GraphQL: ${JSON.stringify(body.errors ?? body)}`);
	return body.data;
}

// pages gathers the nodes of a paginated connection, which the function given selects from each page's data.
async function pages(query, variables, connection) {
	const nodes = [];
	let after = null;
	// Each page continues where the one before ended, until the connection has no next page.
	do {
		const page = connection(await graphql(query, { ...variables, after }));
		nodes.push(...page.nodes);
		after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
	} while (after);
	return nodes;
}

const boardQuery = `query($owner: String!, $number: Int!, $after: String) {
	organization(login: $owner) { projectV2(number: $number) {
		id
		field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
		items(first: 100, after: $after) {
			pageInfo { hasNextPage endCursor }
			nodes {
				id
				fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
				content { ... on Issue { id number state author { __typename } repository { nameWithOwner } } }
			}
		}
	} }
}`;

const issuesQuery = `query($owner: String!, $name: String!, $after: String) {
	repository(owner: $owner, name: $name) {
		milestones(states: OPEN, first: 100) { nodes { title dueOn } }
		issues(states: OPEN, first: 100, after: $after) {
			pageInfo { hasNextPage endCursor }
			nodes {
				id number
				author { __typename }
				milestone { title }
				linkedBranches(first: 10) { nodes { ref { name } } }
				closedByPullRequestsReferences(first: 20) { nodes { isDraft state } }
			}
		}
	}
}`;

const addMutation = `mutation($project: ID!, $content: ID!) {
	addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`;

const removeMutation = `mutation($project: ID!, $item: ID!) {
	deleteProjectV2Item(input: { projectId: $project, itemId: $item }) { deletedItemId }
}`;

const setMutation = `mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
	updateProjectV2ItemFieldValue(input: {
		projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option }
	}) { projectV2Item { id } }
}`;

// board reads the project's id, its Status field with the option of each name, and every item that is an issue.
async function board(owner, number) {
	const head = (await graphql(boardQuery, { owner, number, after: null })).organization.projectV2;
	const nodes = await pages(boardQuery, { owner, number }, (data) => data.organization.projectV2.items);
	const options = new Map(head.field.options.map((option) => [option.name, option.id]));
	const items = nodes
		.filter((node) => node.content?.repository)
		.map((node) => ({
			id: node.id,
			status: node.fieldValueByName?.name ?? null,
			repository: node.content.repository.nameWithOwner,
			issue: {
				id: node.content.id,
				number: node.content.number,
				state: node.content.state,
				author: node.content.author?.__typename ?? "User",
			},
		}));
	return { id: head.id, field: head.field.id, options, items };
}

// repository reads the open milestones and the open issues of one repository in the shape board.mjs reads.
async function repository(nameWithOwner) {
	const [owner, name] = nameWithOwner.split("/");
	const head = (await graphql(issuesQuery, { owner, name, after: null })).repository;
	const nodes = await pages(issuesQuery, { owner, name }, (data) => data.repository.issues);
	const issues = nodes.map((node) => ({
		id: node.id,
		number: node.number,
		author: node.author?.__typename ?? "User",
		milestone: node.milestone?.title ?? null,
		// A linked branch without a ref was deleted, so only the branches that exist count.
		branches: node.linkedBranches.nodes.flatMap((link) => (link.ref ? [link.ref.name] : [])),
		pulls: node.closedByPullRequestsReferences.nodes,
	}));
	return { milestones: head.milestones.nodes, issues };
}

// report writes one line to standard output and, in a workflow, to the run summary. check lists the changes and writes nothing.
function report(line) {
	console.log(line);
	// In a workflow, the run summary shows the line too.
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

// sync brings the board's items of each repository named to the status the rules give them, or lists the changes alone
// where write is false.
async function sync(names, write) {
	const [owner, number] = process.env.PROJECT.split("/");
	const project = await board(owner, Number(number));

	// Each repository compares its own issues with its own items on the board.
	for (const name of names) {
		const { milestones, issues } = await repository(name);
		const items = project.items.filter((item) => item.repository === name);
		const list = changes({ milestones, issues, items });
		report(`${name}: ${list.length} changes`);

		// Each change adds the issue where the board lacks it, then sets its status, where the run writes.
		for (const change of list) {
			report(`- ${name}#${change.number}: ${change.status === null ? "removed" : `${change.item ? "" : "added, "}${change.status}`}`);
			// A check run lists the change and moves on.
			if (!write) continue;
			// An item without a status leaves the board.
			if (change.status === null) {
				await graphql(removeMutation, { project: project.id, item: change.item });
				continue;
			}
			const option = project.options.get(change.status);
			// A status the board lacks stops the run, as the rules and the board must agree.
			if (!option) throw new Error(`The board's Status field has no option ${change.status}.`);
			const item = change.item ?? (await graphql(addMutation, { project: project.id, content: change.content })).addProjectV2ItemById.item.id;
			await graphql(setMutation, { project: project.id, item, field: project.field, option });
		}
	}
}

const pullQuery = `query($owner: String!, $name: String!, $number: Int!) {
	repository(owner: $owner, name: $name) { pullRequest(number: $number) {
		author { __typename }
		closingIssuesReferences(first: 10) { nodes {
			number
			labels(first: 1) { nodes { name } }
			milestone { title }
			assignees(first: 1) { nodes { login } }
		} }
	} }
}`;

// link passes where the pull request may merge by the rules, naming the issues it closes, and fails naming each gap.
async function link(nameWithOwner, number) {
	const [owner, name] = nameWithOwner.split("/");
	const pull = (await graphql(pullQuery, { owner, name, number })).repository.pullRequest;
	const closes = pull.closingIssuesReferences.nodes.map((issue) => ({
		number: issue.number,
		labels: issue.labels.nodes.map((label) => label.name),
		milestone: issue.milestone?.title ?? null,
		assignees: issue.assignees.nodes.map((user) => user.login),
	}));
	const found = gaps({ author: pull.author?.__typename ?? "User", closes });
	// A pull request without gaps names what it closes.
	if (found.length === 0) {
		report(`${nameWithOwner}#${number}: closes ${closes.length ? closes.map((issue) => `#${issue.number}`).join(", ") : "nothing, as a bot opened it"}.`);
		return;
	}
	report(`${nameWithOwner}#${number}: ${found.join(", ")}. Start from an issue with a label, a milestone and an assignee, and add "Closes #<number>" to the description.`);
	process.exit(1);
}

const issuePullsQuery = `query($owner: String!, $name: String!, $number: Int!) {
	repository(owner: $owner, name: $name) { issueOrPullRequest(number: $number) {
		... on Issue { closedByPullRequestsReferences(first: 10, includeClosedPrs: false) { nodes { number headRefOid } } }
	} }
}`;

// rest sends one request to GitHub's REST API and gives its body, failing on any status outside 2xx.
async function rest(method, path) {
	const response = await fetch(`https://api.github.com/${path}`, {
		method,
		headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: "application/vnd.github+json" },
	});
	// A failed request stops the run with the API's words.
	if (!response.ok) throw new Error(`GitHub REST ${method} ${path}: ${response.status} ${await response.text()}`);
	return response.status === 204 || response.status === 201 ? null : response.json();
}

// recheck runs the issue check again on each open pull request that closes the issue, after the issue changed.
async function recheck(nameWithOwner, number, workflow) {
	const [owner, name] = nameWithOwner.split("/");
	const pulls = closing((await graphql(issuePullsQuery, { owner, name, number })).repository.issueOrPullRequest);
	// Each pull request that closes the issue takes the check again on its head.
	for (const pull of pulls) {
		const { workflow_runs: runs } = await rest("GET", `repos/${nameWithOwner}/actions/runs?head_sha=${pull.headRefOid}&event=pull_request&per_page=50`);
		const id = rerun(runs, workflow);
		// A run still going reads the new state itself, so only a finished one runs again.
		if (id === null) continue;
		await rest("POST", `repos/${nameWithOwner}/actions/runs/${id}/rerun`);
		report(`${nameWithOwner}#${pull.number}: checks #${number} again in run ${id}.`);
	}
}

const [command, ...args] = process.argv.slice(2);
// link takes one repository and one pull request number.
if (command === "link" && args.length === 2) {
	await link(args[0], Number(args[1]));
}
// recheck takes one repository, one issue number and the caller's workflow name.
else if (command === "recheck" && args.length === 3) {
	await recheck(args[0], Number(args[1]), args[2]);
}
// check and sync take at least one repository.
else if (["check", "sync"].includes(command) && args.length > 0) {
	await sync(args, command === "sync");
}
// Any other call prints how to call it.
else {
	console.error("usage: node project.mjs check|sync owner/repository... | link owner/repository number | recheck owner/repository issue workflow");
	process.exit(2);
}
