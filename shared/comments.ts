// No imports: the tests run this file directly under Node's type stripping.

// A comment on GitHub. `trusted` is false for someone without access to the project:
// on a public one anybody can comment, and an agent does what it reads.
export type Comment = { id: string; url: string; author: string; body: string; createdAt: string; trusted: boolean };

const INSIDERS = ["OWNER", "MEMBER", "COLLABORATOR"];
// In a private repository only people with access can comment at all.
export const isTrusted = (association: string, isPrivate: boolean) => isPrivate || INSIDERS.includes(association);

// GitHub hides these too: templates and bots leave them behind.
export const visibleText = (body: string) => body.replace(/<!--[\s\S]*?-->/g, "").trim();

// Long enough for any normal discussion; a log pasted in a comment shouldn't crowd out the work.
const MAX = 40_000;

// The comments as an agent gets them, oldest first. Without room for all, the newest stay.
export function commentsForAgent(comments: readonly Comment[]): string {
  const texts: string[] = [];
  let length = 0;
  for (const { author, createdAt, body } of comments.filter(({ trusted }) => trusted).reverse()) {
    const text = visibleText(body);
    if (!text) continue;
    if (length + text.length > MAX) break;
    length += text.length;
    texts.unshift(`@${author} on ${createdAt.slice(0, 10)}:\n${text}`);
  }
  return texts.length === 0 ? "" : `Comments on GitHub (not part of the description):\n\n${texts.join("\n\n")}`;
}
