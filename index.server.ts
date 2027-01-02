import type { PluginServerContext } from "@getpaseo/plugin/server";
import { archiveCard, listBoards, listStatuses, loadBoard, moveCard, updateCard } from "./server/board";
import { listComments } from "./server/comments";
import { createIssue, listDrafts } from "./server/drafts";
import { addIssueTools, forgetAgent } from "./server/issue-tools";
import { rememberPaseo } from "./server/paseo";
import { deletePlan, listPlans, pausePlan, planBuildFailed, runDuePlans, runPlan, savePlan, stopPlans } from "./server/plans";
import { listPulls, mergePull } from "./server/pulls";
import { addSettings } from "./server/settings";
import { addToQueue, endQueue, listQueue, runQueue, stopQueue, tellPlans } from "./server/queue";
import { cancelSchedule, createSchedule, deleteCard, listSchedules, runDueSchedules } from "./server/schedules";
import {
  addToQueueRpc,
  archiveCardRpc,
  cancelScheduleRpc,
  createCardRpc,
  createScheduleRpc,
  deleteCardRpc,
  deletePlanRpc,
  listBoardsRpc,
  listCommentsRpc,
  listDraftsRpc,
  listPlansRpc,
  listPullsRpc,
  listQueueRpc,
  listSchedulesRpc,
  listStatusesRpc,
  loadBoardRpc,
  mergePullRpc,
  moveCardRpc,
  pausePlanRpc,
  runPlanRpc,
  savePlanRpc,
  stopQueueRpc,
  updateCardRpc,
} from "./shared/board";

export default function contribute(server: PluginServerContext) {
  addSettings(server);
  server.handle(loadBoardRpc, (input, context) => {
    rememberPaseo(context);
    return loadBoard(input);
  });
  server.handle(listBoardsRpc, listBoards);
  server.handle(listStatusesRpc, listStatuses);
  server.handle(createCardRpc, createIssue);
  server.handle(listDraftsRpc, listDrafts);
  server.handle(updateCardRpc, updateCard);
  server.handle(moveCardRpc, moveCard);
  server.handle(archiveCardRpc, archiveCard);
  server.handle(deleteCardRpc, deleteCard);
  server.handle(listCommentsRpc, listComments);
  server.handle(listPullsRpc, listPulls);
  server.handle(mergePullRpc, mergePull);
  server.handle(createScheduleRpc, createSchedule);
  server.handle(listSchedulesRpc, listSchedules);
  server.handle(cancelScheduleRpc, cancelSchedule);
  server.handle(listPlansRpc, listPlans);
  server.handle(savePlanRpc, savePlan);
  server.handle(deletePlanRpc, deletePlan);
  server.handle(pausePlanRpc, pausePlan);
  server.handle(runPlanRpc, runPlan);
  server.handle(listQueueRpc, listQueue);
  server.handle(addToQueueRpc, addToQueue);
  server.handle(stopQueueRpc, stopQueue);
  tellPlans(planBuildFailed);
  // Agent activity also hands over a Paseo API, so schedules fire after a
  // daemon restart even if nobody opens the board.
  const unsubscribe = [
    server.addHook("agent.open.before", addIssueTools),
    server.addHook("agent.archive.after", async ({ agent }) => forgetAgent(agent.id)),
    server.on("agent.created", (_event, context) => rememberPaseo(context)),
    server.on("agent.turn_ended", (_event, context) => rememberPaseo(context)),
  ];
  const timer = setInterval(() => {
    void runDueSchedules();
    void runDuePlans().then(runQueue);
  }, 30_000);
  return () => {
    stopPlans();
    endQueue();
    clearInterval(timer);
    for (const off of unsubscribe) off();
  };
}
