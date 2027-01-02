import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { listCommentsRpc } from "../shared/board";
import { commentsForAgent, isTrusted } from "../shared/comments";
import { graphql } from "./gh";

type RawComment = {
  id: string;
  url: string;
  body: string;
  createdAt: string;
  isMinimized: boolean;
  authorAssociation: string;
  // Null once the account is deleted.
  author: { login: string } | null;
};

// ponytail: the last 100; an issue with more has outgrown a card.
export async function listComments({ repo, number }: RpcInput<typeof listCommentsRpc>): Promise<RpcOutput<typeof listCommentsRpc>> {
  const [owner, name] = repo.split("/");
  const { repository } = await graphql<{ repository: { isPrivate: boolean; issue: { comments: { nodes: RawComment[] } } } }>(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        isPrivate
        issue(number: $number) {
          comments(last: 100) { nodes { id url body createdAt isMinimized authorAssociation author { login } } }
        }
      }
    }`,
    { owner, name, number },
  );
  return {
    comments: repository.issue.comments.nodes
      .filter((comment) => !comment.isMinimized)
      .map(({ id, url, body, createdAt, authorAssociation, author }) => ({
        id,
        url,
        body,
        createdAt,
        author: author?.login ?? "ghost",
        trusted: isTrusted(authorAssociation, repository.isPrivate),
      })),
  };
}

// For where nobody is there to see an error: the agent is then told to look itself.
export const readCommentsForAgent = (repo: string, number: number) =>
  listComments({ repo, number }).then(
    ({ comments }) => commentsForAgent(comments),
    () => "The comments on GitHub couldn't be loaded. Read them yourself if you can.",
  );
