import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { listPullsRpc, mergePullRpc } from "../shared/board";
import { type RawCheck, readChecks } from "../shared/pulls";
import { graphql } from "./gh";

type RawPull = {
  id: string;
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  mergeable: string;
  mergeStateStatus: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  baseRefName: string;
  headRefName: string;
  headRefOid: string;
  repository: { viewerPermission: string | null; viewerDefaultMergeMethod: "MERGE" | "SQUASH" | "REBASE" };
  commits: { nodes: { commit: { statusCheckRollup: { contexts: { nodes: RawCheck[] } } | null } }[] };
};

// The pull requests that close an issue. Ones closed without merging are left out.
export async function listPulls({ repo, number }: RpcInput<typeof listPullsRpc>): Promise<RpcOutput<typeof listPullsRpc>> {
  const [owner, name] = repo.split("/");
  const { repository } = await graphql<{ repository: { issue: { closedByPullRequestsReferences: { nodes: RawPull[] } } } }>(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        issue(number: $number) {
          closedByPullRequestsReferences(first: 10, includeClosedPrs: true) {
            nodes {
              id number title url state isDraft mergeable mergeStateStatus additions deletions changedFiles baseRefName headRefName headRefOid
              repository { viewerPermission viewerDefaultMergeMethod }
              commits(last: 1) {
                nodes {
                  commit {
                    statusCheckRollup {
                      contexts(first: 100) {
                        nodes {
                          ... on CheckRun {
                            name status conclusion startedAt detailsUrl
                            checkSuite { workflowRun { workflow { name } } }
                          }
                          ... on StatusContext { context state createdAt targetUrl }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }`,
    { owner, name, number },
  );
  return {
    pulls: repository.issue.closedByPullRequestsReferences.nodes.flatMap((pull) =>
      pull.state === "CLOSED"
        ? []
        : [
            {
              id: pull.id,
              number: pull.number,
              title: pull.title,
              url: pull.url,
              merged: pull.state === "MERGED",
              draft: pull.isDraft,
              mergeable: pull.mergeable,
              mergeState: pull.mergeStateStatus,
              additions: pull.additions,
              deletions: pull.deletions,
              changedFiles: pull.changedFiles,
              base: pull.baseRefName,
              branch: pull.headRefName,
              head: pull.headRefOid,
              canWrite: ["ADMIN", "MAINTAIN", "WRITE"].includes(pull.repository.viewerPermission ?? ""),
              method: pull.repository.viewerDefaultMergeMethod,
              checks: readChecks(pull.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []),
            },
          ],
    ),
  };
}

// `head` is the commit you saw: GitHub refuses if something was pushed since.
export async function mergePull({ id, head, method }: RpcInput<typeof mergePullRpc>): Promise<RpcOutput<typeof mergePullRpc>> {
  await graphql(
    `mutation($id: ID!, $head: GitObjectID!, $method: PullRequestMergeMethod!) {
      mergePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head, mergeMethod: $method }) { clientMutationId }
    }`,
    { id, head, method },
  );
  return {};
}
