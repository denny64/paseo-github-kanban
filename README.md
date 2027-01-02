# GitHub Kanban for Paseo

A kanban board for [Paseo](https://paseo.sh) that stores everything in GitHub issues. Every git project's issues are on one board, and each card is tagged with its project. It has no database, no extra service and no token to set up.

Each card is an issue. Talk it through with an agent in the card, then press **Start build**: Paseo starts an agent in a new worktree with the issue attached.

## Install

```bash
paseo plugin add denny64/paseo-github-kanban
```

Open **Kanban** in the Paseo sidebar.

This plugin needs:

- Paseo 0.22.4 or later.
- The [GitHub CLI](https://cli.github.com) installed and signed in (`gh auth login`) on the machine running the Paseo daemon.
- A git project whose remote is on GitHub.
- Optional, for a GitHub project behind the columns: `gh auth refresh -s project`.

## How the board maps to GitHub

Pick a board, which is a GitHub project (Projects v2), next to **Issues** at the top. A project, here, is a git project in Paseo. The board shows the issues in that GitHub project, and the columns follow its **Status** field:

| Column      | GitHub issue |
| ----------- | ------------ |
| To do       | Open, with any other status                            |
| In progress | Open, with a status like "In Progress" |
| In review   | Open, with an open pull request that closes it, or a status like "In Review" |
| Done        | Closed as completed |

The list has your own projects, those of your organizations, and those linked to a repo you work on. If you own one open project, the board starts with it. Switching clears the filters. Only issues of your projects in Paseo can be shown; the line below the title, which a phone leaves out, says how many of their open issues are not on the board. Moving a card sets its Status, and a new issue is added to the board. To drop cards on **In review**, the Status field needs an "In Review" option.

For other columns, open **Board settings** under the three dots at the top. Choose the statuses that get a column of their own, give them another name if you like, and say what each is for: to do (new issues land there), in progress (being built), in review (waiting for you) or done (closes the issue). Several columns can have the same purpose, such as Backlog and Ready. An open pull request or a closed issue still goes to a column for that, whatever its status. A status without a column goes with the first column of its kind. Add, rename and reorder the statuses on GitHub; after a rename there, tick it again here. Each board has its own columns. Without a GitHub project only the names of the four columns can change.

Without a board, or when you pick **All issues, by kanban label**, every issue is shown and the labels `kanban:in-progress` and `kanban:in-review` decide the column.

Drag a card to another column to move it. On touch screens, long-press it first. You can also change the status in the card view. Moving a card changes its status or label, or closes or reopens the issue. Dragging an issue from To do to In progress asks whether to start the build too. It remembers your answer unless you untick that, and **Board settings** has the same choice. An issue that already has a build, or a start of its own planned, just moves. You can manage the same board from GitHub, the `gh` CLI, or an agent. Columns keep a minimum width; when they don't fit, the board scrolls sideways, also while you drag. On a phone you see one column and the edge of the next: swipe to it, or tap its name above. You can drop a card on those names too.

In the card view, setting the status to **Done** closes the issue as completed. **Archive**, under the three dots, hides the card. An open issue is closed as "not planned". A done issue stays closed as completed and gets the `kanban:archived` label. Reopen the issue, or remove the label, on GitHub to bring it back.

The chain at the top copies the link to the issue.

**Delete issue** removes the issue and its comments from GitHub for good, after asking you. A scheduled build for it is cancelled; chats, branches and pull requests stay. GitHub only lets admins of a repo do this, so elsewhere the option isn't there.

**Run all**, under the three dots in the To do column's heading (on a phone under **View**), starts a build for every issue in that column, or for those your filters show. It asks first, and says how many there are in which projects. They are built one at a time, in the order of the column. The others say **In the queue**; **Stop the queue**, in the same menu, leaves them in To do. The queue is kept by the daemon, so it goes on with Paseo closed. Issues that already have a build or a start of their own planned are left out. A build doesn't wait for the one before it to be merged, so pull requests of one project can conflict.

To clear out Done, point at a done card and use its archive button (on a phone it's always there), or **Archive all** under the three dots in the Done column's heading.

The board refreshes every 5 minutes and when you come back to it. The three dots at the top have **Refresh**, **Open on GitHub** and **Board settings**. On a phone they are under **View**. The number next to **Kanban** in the sidebar is how many issues are in review, whatever the board is filtered on. It refreshes every 5 minutes too, also while the board is closed.

## New issues

**New issue**, or the **Create new issue** tile below the To do cards (not on a phone), opens a chat window. Pick the project, type your idea and press Enter:

1. Your message becomes an issue right away, with its first line as the title, so nothing gets lost. The window turns into the issue's card.
2. The agent you last started reads the project's code and fills in the title, description, type, priority and labels. Until then the card says **Being written up…**.
3. Above the message field you see its answer, and what it needs to know. Reply there, or press **Start build**.

You can close the card at any time; the agent carries on. It works like any other chat about an issue, described below, so it can only read files and change this one issue. What you chose yourself stays. If the agent fails, the issue stays as you typed it. If the issue can't be created, your text is back in the window.

No project is selected for you, and the window asks again each time you open it. Type to search the projects; Enter picks the first one. Projects that share a GitHub repo appear once. Under the field you can switch to another project, and add a type, priority or labels. What you leave out, the agent decides.

For an idea that goes for more projects, such as a better readme, select the circle in the corner of their tiles and press **Continue**. You type it once, and each project gets its own issue, written up by an agent that reads that project. Type, priority and labels are those that all of them have. The issues are created one after another, and you stay on the board. If one fails, the window keeps your text with only that project selected, so you can try again without doubles.

In the browser and the desktop app you can also add images and text files: with the paperclip, by pasting, or by dropping them anywhere on the window. Text files are added to the description. Images only go to the agent, which describes them, because GitHub has no API to upload them to an issue.

## Planned issues

For work that comes back, such as monthly maintenance. Choose **Plan new issue** under the arrow beside **New issue**, or scroll left from To do to the **Planned** column. In the list, the planned issues are a folded group at the top.

It is a form, without an agent. Fill in the title and description, and a type, priority and labels if you like. Tick one or more projects and choose how often: every so many days, weeks, months or years. It starts at once a month, for the first time a month from now at 9:00.

- However many projects it is for, a plan is one card. Click it to change, pause or delete it, or to create its issues right away.
- When it's time, each project gets its own issue in To do, marked with a repeat icon. A project whose last issue from this plan is still open is skipped.
- A type, priority or label that a project doesn't have is left out there.
- With **Create it and start the build**, the agent you chose also starts on each issue, one at a time and in the same queue as **Run all**.
- What goes wrong shows on the card. A project that failed is tried again after half an hour.

Plans are kept on the machine running the Paseo daemon, in `plugin-data/paseo-github-kanban/plans.json` in Paseo's home folder, not on GitHub. Issues are created with Paseo closed, as long as the daemon runs. If it was off at the time, they are created once when it's back; what was missed before that isn't made up for. Builds need the board to have been open, or an agent to have been active, since the daemon started, and otherwise wait for that.

## Filters and sorting

Cards show their project's icon from Paseo (a coloured letter for a project without one), type, priority, labels and how far their task list is. **Filter** narrows the board down by project, type, priority and label. With a mouse there is a shortcut: click a project icon, type, priority or label on a card or row to filter on it, and again to take it off. The number on **Filter** is how many are on, and the cross beside it clears them. **View** sorts by priority, last update, creation date or project, in either direction. Both menus stay open while you choose; press beside them or Escape to close them. Paseo remembers your choices. Done is sorted by last update when you sort by priority.

**Type** is GitHub's issue type. **Priority** is the issue field with that name; its options are ranked in the order they have on GitHub.

A card in review with tasks that aren't ticked off shows its count in orange.

**Fields**, under **View**, chooses what cards and rows show: project, number, type, priority, task progress, labels, assignees and, in the list, the last update. Paseo remembers it.

## Card view

Click a card to open it. It has the tabs **Details**, **Chat** and, once something is being built, **Build**. The description is shown as Markdown, and task-list items can be ticked. The status, priority, type and labels are next to it, where you can change them, along with the project, board, assignees and dates. On a narrow screen they are a row of buttons below the title, which scrolls sideways. If someone changed a task on GitHub in the meantime, the plugin asks you to refresh instead of overwriting it.

The three dots at the top have **Edit** for the title and description, **Open on GitHub**, **Copy link**, **Archive** and **Delete issue**. With a mouse, a right click on an issue on the board or in the list gives the same menu.

On a phone a card is a screen of its own: Paseo's back button goes to the board. An edit you didn't save is still there when you return. Swipe between the tabs, or tap them. The title scrolls along with the description and then shows in the bar at the top.

When a pull request will close the issue, a purple **Merge** button takes the place of the build button. It asks first, and uses the merge method you last used in that repo. While GitHub wouldn't allow the merge the button is off, with the reason below it. Once merged it is gray and says **Merged**. The checks are one line ("3/4 passed"); press it to see each job. The arrow beside the button has **See diff**, which opens the changes on GitHub. For a draft the button is gray and says **Draft**. **PR** among the fields opens the pull request on GitHub, and **Start another build** is under the three dots.

While the pull request is open and the builder isn't working, **Continue build** is above that button. It leads to the builder, for when it stopped halfway or something should still change. On a phone it takes the place of **Draft**, and is under the arrow beside **Merge**.

Once the pull request is merged, **Create follow-up** is there instead (on a phone in place of **Merged**). It opens the window for a new issue, in the same project. The agent that writes it up gets the earlier issue, its comments and what was merged, and the new issue ends with "Follow-up to #12", which links the two on GitHub. The cross beside that line in the window leaves both out.

On the board and in the list an icon shows the pull request: green when it's open, purple when it's merged, red when it can't be merged and gray for a draft. It is red for conflicts, a branch that is behind, or a required check or review that is missing. Hide it with **Pull request** under **View → Fields**.

Escape closes the card, or the menu in front of it, and leaves a working agent alone. While you edit it closes the card too, and asks first if you changed something. You can change the key in Paseo under **Settings → Shortcuts**. A message you didn't send is still there when you open the card again.

## Comments

If an issue has comments on GitHub, they are below the description, refreshed every minute while the card is open. You write one on GitHub itself.

Agents get the comments too: when a chat or a build starts, and each time a chat reads the issue. Where a comment and the description differ, a builder follows the latest comment. A comment written during a build doesn't reach it. In a public repo anyone can comment, so agents only get comments from people with access to it; the card shows the others with a note.

## List view

**View** switches between the board and a **list view**. Priority and type are icons in both, with the type icons styled after Jira: a blue tick box for a task, a green bookmark for a feature and a red bug. Low priority is a blue arrow, as in Jira. The filters use the same icons. The list shows every card on one page, grouped by column, with its project, labels, assignee and last update. Paseo remembers which view you chose.

## Chatting about an issue

To see the board first when you open Paseo, switch on **Open Kanban when Paseo starts** in the plugin's settings. A phone app does it when it starts, not when you return to it.

Type in the field below the issue. The agent starts with your first message, not before. It reads the issue and the code, and saves what you decide in the issue's title or description by itself. That matters, because the agent that builds only sees the issue, not the chat. The card stays where it is.

You stay on the issue while the agent works. The line above the field says what it's doing and then how its answer starts; **Show chat** opens the whole conversation in the **Chat** tab. A message you send while the agent is busy waits its turn.

In the Chat tab you can start another chat with **+**, switch between them, or open one in Paseo itself. These chats stay in Paseo; they are not comments on GitHub.

An archived chat stays in the card, marked **Archived**, and you can still read it. Your next message starts a new one. An archived build also still counts as a build. Press **Continue** below it to go on, with or without a message. The same agent goes on if its worktree is still there. Otherwise a new one starts on the branch of the pull request, and is told what the last one said.

The agent runs in the project's own checkout, without a worktree, and can't change files: everything except reading files and updating this one issue is refused. If the issue changed since the agent last read it, its update is refused too and it has to read the issue again, so your own edits stay. Changing the issue needs an agent that accepts tools from Paseo plugins.

## Building an issue

Press **Start build**, the green button next to the issue (beside the tabs on a narrow screen). The plugin:

1. Creates a workspace on a new worktree branched from the project.
2. Starts the agent there with the latest version of the issue and its comments attached.
3. Moves the card to **In progress** and opens the **Build** tab with the agent's chat.

It uses the agent you started last. The arrow beside the button has the options: the agent, its thinking level, the time, something to add, and the **Standard text** that goes along. Once there is a build, the button goes to it (**Go to build**, or **Continue build** when the builder isn't working), and the options let you start another. On a narrow screen the **Build** tab takes its place, and **Start another build** is under the three dots. The tab also shows chats on the branch of a pull request that closes the issue.

The first message tells the agent to tick off the issue's tasks as it finishes them, and to say in the pull request what is still open. It has a tool for that which changes nothing else in the issue, if it accepts tools from Paseo plugins; otherwise it uses `gh`.

That message also tells it to open a pull request that includes `Closes #N`. The card then moves on its own:

- When the pull request opens, the card moves to **In review**, because GitHub links the pull request to the issue.
- When the pull request merges, GitHub closes the issue and the card moves to **Done**.

## Scheduling an agent

To start an agent later, for example overnight, open the options beside **Start build**, choose a time instead of **Now** and press **Schedule build**. The choices are in 1 or 3 hours, or the next 11 pm, 2 am or 9 am. The card shows a clock with the start time.

The Paseo daemon starts the agent at that time, even if the app is closed, using the agent, thinking level and first message you chose, and the issue as it is by then. Then it moves the card to **In progress**.

Open the card to reschedule or cancel. Starting the agent by hand also cancels the schedule. If a scheduled start fails, the card shows why until you dismiss it.

After the daemon restarts, a due start waits until the board loads or any agent does something, so it can run a few minutes late.

## Limitations

- The board shows up to 500 open issues and the 30 most recently closed ones.
- Dragging moves a card between columns but not within one, because GitHub issues have no manual order.
- Priority and type only show for projects that have them on GitHub.
- While a card has an open pull request, it stays in **In review**. Dragging it to another column won't stick until the pull request is merged or closed.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"      # then: paseo plugin reload paseo-github-kanban
```

## License

MIT
