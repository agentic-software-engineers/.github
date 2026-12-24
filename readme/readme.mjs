// NAME
//        readme.mjs — check that a repository's README shows the tagline the shared list holds for it
//
// SYNOPSIS
//        node readme.mjs check README taglines.json repository
//
// DESCRIPTION
//        Reads the README's tagline, the first centred bold line of its header, and the entry of taglines.json whose
//        repository field names the repository given. artwork keeps taglines.json at the commit artwork.commit names,
//        so every README follows one list. check passes where both texts are equal and fails naming both otherwise.
//
// SEE ALSO
//        artwork.commit, ../.github/workflows/readme.yaml

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The README's tagline, the first bold line inside a centred paragraph.
const taglinePattern = /<p align="center">\s*<b>([^<]*)<\/b>\s*<\/p>/;

// check gives the gap between the README's tagline and the shared one for the repository named, or null where none.
export function check(readme, taglines, repository) {
	const entry = Object.values(taglines).find((project) => project.repository === repository);
	// A repository needs its entry before its README can follow it.
	if (!entry) return `the shared list holds no tagline for ${repository}`;

	const shown = readme.match(taglinePattern)?.[1].trim();
	// A README without the centred bold line misses the tagline as a whole.
	if (shown === undefined) return `README shows no tagline where the shared list holds "${entry.tagline}"`;
	// A README with other words names both, so the fix reads off the message.
	if (shown !== entry.tagline) return `README shows "${shown}" where the shared list holds "${entry.tagline}"`;
	return null;
}

// The command line runs the check on the files named and fails with the gap it finds.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [command, readme, taglines, repository] = process.argv.slice(2);
	// The one command is check, with every argument it reads.
	if (command !== "check" || !repository) {
		console.error("usage: node readme.mjs check README taglines.json repository");
		process.exit(2);
	}
	const gap = check(readFileSync(readme, "utf8"), JSON.parse(readFileSync(taglines, "utf8")), repository);
	// A gap fails the run with its words, and a match passes quietly.
	if (gap) {
		console.error(gap);
		process.exit(1);
	}
}
