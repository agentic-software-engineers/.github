import assert from "node:assert/strict";
import { test } from "node:test";

import { check } from "./readme.mjs";
import { readme, tagline, taglines } from "./fixture.mjs";

// A README that shows its repository's tagline passes.
test("README with the shared tagline passes", () => {
	const page = readme();

	const got = check(page, taglines(), "example");

	assert.equal(got, null);
});

// A README whose tagline differs names both texts.
test("README with another tagline fails with both texts", () => {
	const page = readme("Some other words.");

	const got = check(page, taglines(), "example");

	assert.equal(got, `README shows "Some other words." where the shared list holds "${tagline}"`);
});

// A README without a centred bold line names the tagline it misses.
test("README without a tagline fails with the shared one", () => {
	const page = "<h1>example</h1>\n";

	const got = check(page, taglines(), "example");

	assert.equal(got, `README shows no tagline where the shared list holds "${tagline}"`);
});

// A repository the shared list doesn't hold fails, so every repository gets its entry.
test("repository missing from the list fails", () => {
	const page = readme();

	const got = check(page, taglines(), "example.net");

	assert.equal(got, `the shared list holds no tagline for example.net`);
});

// The tagline is the first centred bold line, so later bold text in the page stays free.
test("later bold lines leave the tagline alone", () => {
	const page = `${readme()}\n<p align="center">\n  <b>Some other words.</b>\n</p>\n`;

	const got = check(page, taglines(), "example");

	assert.equal(got, null);
});
