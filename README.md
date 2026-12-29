# GitHub Kanban for Paseo

A kanban board for [Paseo](https://paseo.sh) that stores everything in GitHub issues. Every git project's issues are on one board, and each card is tagged with its repo. It has no database, no extra service and no token to set up.

Each card is an issue. Pick a card, choose an agent, and Paseo starts it in a new worktree with the issue attached.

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

Pick a GitHub project (Projects v2) next to **Issues** at the top. The board then shows the issues in that project, and the columns follow its **Status** field:

| Column      | GitHub issue |
| ----------- | ------------ |
| To do       | Open, with any other status                            |
| In progress | Open, with a status like "In Progress" |
| In review   | Open, with an open pull request that closes it, or a status like "In Review" |
| Done        | Closed as completed |

The list has your own projects, those of your organizations, and those linked to a repo you work on. If you own one open project, the board starts with it. Switching clears the filters. Only issues from repos that are a project in Paseo can be shown; the line below the title says how many open issues of those repos are not on the board. Moving a card sets its Status, and a new issue is added to the project. To drop cards on **In review**, the Status field needs an "In Review" option.

Without a project, or when you pick **All issues, by kanban label**, every issue is shown and the labels `kanban:in-progress` and `kanban:in-review` decide the column.

Drag a card to another column to move it. On touch screens, long-press it first, and on a phone drop it on the column tabs. You can also use the buttons in the card view. Moving a card changes its status or label, or closes or reopens the issue. You can manage the same board from GitHub, the `gh` CLI, or an agent. Columns keep a minimum width; when they don't fit, the board scrolls sideways, also while you drag.

In the card view, **Close issue** closes it as completed and the card moves to Done. **Archive** hides the card. An open issue is closed as "not planned". A done issue stays closed as completed and gets the `kanban:archived` label. Reopen the issue, or remove the label, on GitHub to bring it back.

To clear out Done, use the archive button on a done card or **Clear** in the Done column's heading.

**New issue** creates an issue and asks which project it belongs to. Projects that share a GitHub repo appear once. The board refreshes every 5 minutes and when you press refresh.

## Filters and sorting

Cards show their project's icon from Paseo (a coloured letter for a project without one), type, priority, labels and how far their task list is. The bar above the board filters on repo, type, priority and label, and sorts by priority, last update, creation date or repo, in either direction. Paseo remembers your choices. Done is sorted by last update when you sort by priority.

**Type** is GitHub's issue type. **Priority** is the issue field with that name; its options are ranked in the order they have on GitHub.

## Card view

Click a card to open it. The description is shown as Markdown, and task-list items can be ticked. The column, type, priority and labels are next to it, where you can change them, along with the GitHub project, assignees and dates. If someone changed a task on GitHub in the meantime, the plugin asks you to refresh instead of overwriting it.

The pencil at the top edits the title and description. Next to it you can copy the issue's GitHub link or open it.

When a pull request will close the issue, the card view shows it with its checks. **Merge pull request** merges it, after a confirmation and with the merge method you last used in that repo. The button is off while GitHub wouldn't allow the merge, with the reason next to it. **View changes** opens the diff on GitHub.

## List view

The toggle in the header switches between the board and a **list view**. Priority and type are icons in both, with the type icons styled after Jira: a blue tick box for a task, a green bookmark for a feature and a red bug. Low priority is a blue arrow, as in Jira. The filters use the same icons. The list shows every card on one page, grouped by column, with its repo, labels, assignee and last update. Paseo remembers which view you chose.

## Starting an agent

To see the board first when you open Paseo, switch on **Open Kanban when Paseo starts** in the plugin's settings.

Open a card: the field at the bottom starts an agent on it. If there is already a chat about the issue, you see that first, with **Go to chat** and **Start a new chat**. The plugin recognises chats it started, and chats on the branch of a pull request that closes the issue. The ▶ button on a card or list row opens the card with that field ready to type in. Your own message is optional, because a standard text goes along with it; **Standard text** shows it and lets you edit it. Pick an agent under the field and press **Start agent**. The plugin:

1. Creates a workspace on a new worktree branched from the project.
2. Starts the agent there with the issue attached.
3. Moves the card to **In progress**.

Switch from **Build** to **Discuss** to talk the issue through first. The agent reads the issue and the code, says what it thinks and waits for your go-ahead. The conversation goes on in Paseo's own chat, and the card stays where it is.

In Build, the first message tells the agent to open a pull request that includes `Closes #N`. The card then moves on its own:

- When the pull request opens, the card moves to **In review**, because GitHub links the pull request to the issue.
- When the pull request merges, GitHub closes the issue and the card moves to **Done**.

## Scheduling an agent

To start an agent later, for example overnight, choose a time instead of **Now** under the field, then press **Schedule**. The choices are in 1 or 3 hours, or the next 11 pm, 2 am or 9 am. The card shows a clock with the start time.

The Paseo daemon starts the agent at that time, even if the app is closed, using the agent, thinking level and first message you chose. Then it moves the card to **In progress**. Images aren't kept for scheduled starts.

Open the card to reschedule or cancel. Starting the agent by hand also cancels the schedule. If a scheduled start fails, the card shows why until you dismiss it.

After the daemon restarts, a due start waits until the board loads or any agent does something, so it can run a few minutes late.

## Limitations

- The board shows up to 500 open issues and the 30 most recently closed ones.
- Dragging moves a card between columns but not within one, because GitHub issues have no manual order.
- Priority and type only show for repos that have them on GitHub.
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
