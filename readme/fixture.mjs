// The example values every README test draws from: one public and one private repository, and the README header each
// of them carries.

export const tagline = "Write the example. Push the code. Get the result.";

// taglines builds the shared list with one entry for the repository named, holding the tagline given.
export function taglines(repository = "example", text = tagline) {
	return { example: { repository, tagline: text }, other: { repository: "example.org", tagline: "Other words.", private: true } };
}

// readme builds a README whose header shows the tagline given as its centred bold line.
export function readme(text = tagline) {
	return `<h1 align="center">example</h1>\n\n<p align="center">\n  <b>${text}</b>\n</p>\n\nThe rest of the page.\n`;
}
