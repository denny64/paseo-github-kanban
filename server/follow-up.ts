import { type FollowUp, followUpContext } from "../shared/draft";
import { readCard } from "./board";
import { readCommentsForAgent } from "./comments";
import { gh } from "./gh";
import { listPulls } from "./pulls";

// What came before a follow-up, for the agent that writes it up. Worth having, but not
// worth failing for: the issue exists by now.
export async function readFollowUp(repo: string, number: number): Promise<string> {
  const [card, comments, pulls] = await Promise.all([
    readCard(repo, number, null).catch(() => null),
    readCommentsForAgent(repo, number),
    readPulls(repo, number).catch(() => []),
  ]);
  return followUpContext({ number, title: card?.title ?? null, body: card?.body ?? "", comments, pulls });
}

async function readPulls(repo: string, number: number): Promise<FollowUp["pulls"]> {
  const { pulls } = await listPulls({ repo, number });
  return Promise.all(
    pulls.filter((pull) => pull.merged).map(async (pull) => {
      // By link, as it can be in another repo.
      const { body, files } = JSON.parse(await gh(["pr", "view", pull.url, "--json=body,files"])) as { body: string; files: { path: string }[] };
      return { number: pull.number, title: pull.title, body, files: files.map(({ path }) => path) };
    }),
  );
}
