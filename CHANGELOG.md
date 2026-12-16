# Changelog

One section per release, assembled by `scripts/release.sh prepare` from the
`## Changelog` section of every pull request merged since the last tag. Nothing
here is edited between releases, except a `## Unreleased` section for a note no
single PR owns. The release workflow extracts the section matching the tag it
was triggered by and uses it as the GitHub Release body, so a tag with no
matching section here fails the release rather than publishing an empty one.

Versions follow the `YY.MDD.patch` calver form with a stage suffix while
unstable (`## 26.824.0-alpha`); tags carry a `v` prefix (`v26.824.0-alpha`).

## 26.1216.0-beta

- Agents can make an HTML or Markdown artifact (a report, a chart, a page) with the new artifact MCP tools, and change it later. It opens in its own tab, and HTML runs in a sandbox that cannot reach your files.
- The Artifacts panel lists the artifacts a chat made and a Library for the project, space or Home. From a row you can open it, pick an earlier version, rename or delete it, or jump to the chat that made it.
- Deleting a chat or a space says how many artifacts it made and keeps them unless you choose to delete them too.
- Space Settings has an Agents section: pick "Only selected" to limit which agents and accounts the space's chats and projects can use.
- A project without its own "Only selected" follows its space, shown as "Same as space" in Project Settings. A project's own selection can still pick from every enabled agent.
- An agent or account outside the rule is refused wherever a session starts, including sessions another agent starts over MCP, autopilot workers and second opinions.
- Second opinion skips a reviewer the project or space does not allow, and says why when the saved reviewer is not allowed.
- Moving a project to another space says when its allowed agents change.
- Deleting a space forgets its agent rules and those of the projects under it.
- Links and file paths in a sent prompt open the same way they do in a reply.
- A project or worktree dropped into the composer shows a Show project or Show worktree button instead of an empty editor, and any other folder gets Show in Finder.
- A new chat gets focus on the first try after a worktree's first chat.
- The pull request number on a branch line in the sidebar opens the PR on the forge.
- The review requests menu shows progress while a review worktree is created, and long PR titles wrap instead of scrolling the menu sideways.
- macOS 26.1216.0-beta ships; Android unchanged at 26.1206.0-beta; browser extension unchanged at 26.1126.0; push relay unchanged at 26.1030.0-beta.

## 26.1206.0-beta

- A project with more than 20 branches now shows PR state for all of them. Before, the last ones in the list stayed in Working even after their PR was reviewed or merged.
- Type `/` in a chat to see Tori's own commands, marked **Tori**: `/btw`, `/fork`, `/resume`, `/restart`, `/diff`, `/status`, `/plan`, `/add-dir`, `/copy` and `/export`. They run in Tori and never go to the agent, so they work mid-turn too. A Tori command with the same name as the agent's one replaces it in the list
- `/restart` restarts a Claude chat's agent and keeps the conversation, the mode, the model and any folders it was given
- New **Let chats use Chrome** setting in Settings > Chat, and a **Chrome** switch in the session menu, so Claude can use your own Chrome through Claude in Chrome. Needs a claude.ai login and the extension. `/chrome` opens it
- Session details can now manage a running Claude chat's MCP servers: **Sign in**, **Reconnect**, **Sign out**, **Turn on** / **Turn off** and **Refresh**. `/mcp` opens it
- Session details lists Claude's memory files (user, project, local and auto memory) with **Open**. `/memory` opens it
- Claude's page in Settings has a **Permissions** group for allow, ask and deny rules across the user, project and local settings files: add, move and remove. Running chats follow a change from their next tool call. `/permissions` opens it
- The **Plugins** group on Claude's page can install a plugin by name, turn one on or off and set its options. Open chats pick up the change without a restart. `/plugin` opens it
- New read-only **Hooks** group on Claude's page, grouped by event. `/hooks` opens it
- On the phone, `/btw`, `/fork`, `/status` and `/copy` work from the composer, and a chat shows its side chats under its title to open, read and answer
- Chats and agent tabs come back after a restart even when Tori can't find their session at launch. Before, one bad launch dropped them from the tab bar for good
- Switching to another space and back keeps the chat you were in. Before, it could jump to a different chat if you got there with Cmd+number, Ctrl+Tab, **New chat** or by closing a tab
- Review tab in the Pull Requests panel: **Approve** and **Request changes** work on other people's PRs from a worktree again. It said it's your own pull request
- A queued message waits while you edit it, instead of going out when the turn ends
- A message that is steering the running turn can be edited now. Editing it calls the steer off
- Selecting text in a dialog doesn't drag the window anymore
- Project row in the sidebar keeps its **...** button while the review requests menu is open, so the icons don't shift under the pointer
- A space icon shows what its chats are doing even when a pull request waits on you. The pull request icon shows only when nothing else is going on
- Settings > Agents: when an agent shows **Not installed** because Tori could not read your login shell's PATH, the card says so
- macOS 26.1206.0-beta ships; Android 26.1206.0-beta ships; browser extension unchanged at 26.1126.0; push relay unchanged at 26.1030.0-beta.

## 26.1126.1-beta

- The usage card in the title bar has its padding back, and other popovers get theirs back too.
- The session menu's separators line up and the usage figures have proper space under them.
- Session details in the session menu no longer gets cut off when the chat pane is narrow.
- macOS 26.1126.1-beta ships; Android 26.1126.1-beta ships; browser extension unchanged at 26.1126.0; push relay unchanged at 26.1030.0-beta.

## 26.1126.0-beta

- **Tori now needs macOS 26 or later.** If your Mac is on macOS 13, 14 or 15, do not install this update: Tori will not open afterwards. Update macOS first, or stay on the version you have.
- Menu bar rows name the branch next to the project, so chats on the same project in different worktrees are easy to tell apart.
- Changed submodules show up as their own sections in Changes, and the file tree marks submodule folders with a badge.
- When a turn changes a submodule, chat says so and says what it still needs (a commit, a PR). The agent is told which folders are submodules.
- Checkpoints cover submodules in their own repos, and a revert puts them back unless their commit moved.
- A new worktree clones its submodules before running setup. Removing a worktree warns if work is left in a submodule.
- A push whose submodule pointer names an unpushed commit is refused, with an option to push the submodule first. Submodule pull requests are linked.
- Git, setup, fetch, proposal and PR toasts name the checkout they are about and link to it. The second fetch error toast is gone.
- Up arrow in the composer keeps walking through older prompts after it recalls a `/command`. Before, the slash menu opened and took over the arrows.
- A new chat focuses the composer.
- Only scrolling yourself takes the transcript off the bottom.
- Script tabs come back after a quit, with an offer to run them again.
- A branch is counted from where it left its base, even after the base was rewritten.
- The file tree refreshes for writes under gitignored folders it has open.
- `.mdx` is highlighted as markdown with the markdown icon, and `.markdown` and `.mkd` preview like `.md`.
- macOS 26.1126.0-beta ships; Android 26.1126.0-beta ships; browser extension 26.1126.0 ships, rolling out on the Chrome Web Store; push relay unchanged at 26.1030.0-beta.

## 26.1120.0-beta

- Tooltips wait for you to stop on a control. Moving down the sidebar no longer pops a tooltip on every row you pass, and a tooltip no longer stays over the row you're moving to.
- A chat that has been running all day no longer slows the whole app down a little more with every tool call. The cost of each incoming frame is now close to flat however long the session is.
- Cmd+K is now **Go to Anything**: one list with your spaces, projects, branches and worktrees, Topics, chats, sessions in every space, and review requests, ranked together with commands and settings. Cmd+P still opens on files, and `/` reaches files from Cmd+K.
- With nothing typed, Cmd+K shows **Needs you**, your last five places under **Recent** (Cmd+K then Enter takes you back), and **Suggested** actions for where you are.
- Type an issue or PR number (`92`, `#92`, `tickets#92`, or paste its URL) to find the branch or Topic linked to it, the branch with that PR, a branch with the number in its name, or a chat that mentioned it. When nothing has it, **Look up** asks the host and offers **Start a worktree from** the issue.
- `Cmd+Enter` on a row opens its PR, else its issue, in the browser.
- Link an issue to a branch or Topic after the fact: **Link issue...** and **Unlink issue** in their menus and in Cmd+K.
- When a chat reads an issue or you send it an issue URL, a **Mentioned** chip above the composer offers to link it to the chat's branch or Topic.
- New rows in Cmd+K: Session History, New Terminal, Continue This Session in Chat, the Inbox tabs, Autopilot, Open PR or issue in browser, Copy branch name, Copy path, Open localhost ports, Add worktree to a project, Project settings and their sections, New Topic, New Space, New Project, Attach Folder, Space Settings, Sort Projects into Spaces, Pair a Phone and Show Graph.
- Themes are rows in Cmd+K: arrow onto one to preview it, Enter keeps it, Escape puts yours back.
- Settings with a few fixed values (Timestamps, Transcript density and four more) have a row per value, toggles show On or Off, and every Settings tab has a **Settings:** row.
- Each usage account is a row with its levels and a meter; Enter opens its usage card.
- Paste a file's absolute path into Cmd+K or Cmd+P to go to its worktree and open the file, at a line if you pasted `:12`. Paste `localhost:5173` to go to the worktree serving it.
- Every typed list ends with **New chat:** and your text (a draft, not sent), and a branch-like name also offers **New worktree** with that name. When nothing matches, the box says so and offers **Search files for** your text.
- Fixed: Pair a Phone and the phone indicator opened Settings on whatever tab was last, and a grouped list (Cmd+P's "Recently visited") lost its headings after an update.
- Toasts are easier to spot: they sit on a lifted card with a border and an icon, and follow the theme you picked.
- Finished actions like Pull, Push, Fetch and a finished setup show a green toast.
- Error toasts stay until you close them. Other toasts still go away after 8 seconds, and now wait while Tori is in the background.
- Toasts stack into a deck in the bottom right corner. Hover it, or press `Cmd+Opt+T`, to see them all. **Clear all** closes every toast at once.
- The update notice in the title bar is easier to spot and shows the new version, for example **Update available 26.1120.0**. Click it to open the update panel with **Install**, **What's new** and **Later**.
- While an update downloads, the panel shows a progress bar and **Cancel**. Close the panel any time, the notice keeps the progress and opens the panel again on click.
- When you are several releases behind, **Install** gets the newest release, not the one Tori found when it last checked.
- **What's new** opens the releases list, since one update can skip several releases.
- A theme file can set how strong its borders are: write `borderTint` or `lineTint` with an alpha, like `#e6edf33c`.
- A theme that just misses the contrast floor no longer reports "4.50, needs 4.5".
- macOS 26.1120.0-beta ships; Android 26.1120.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1117.0-beta

- Each account in Settings > Hosts can have a commit author. **Set author** fills it from the host (the noreply address on github.com and gitlab.com). Repos on the account commit as it in Tori, terminals, your editor and agents.
- Each account can have an **SSH key** and a **Signing key**, chosen from `~/.ssh` and your ssh agent. The SSH key is used only for the account's host. **Test** tells you which login the key reaches.
- Commits are signed with the account's signing key. If the key has a passphrase and isn't in your agent, Tori asks for it.
- Project settings > Remote shows **Commits as**, with **Use**, **Use the repo's own** and **Remove it** when the account and the repo's own config disagree.
- Cloning a repo whose host has two or more accounts shows an **Account** select, marking which accounts can read it. Over HTTPS it turns on Tori sign-in for that host and says so.
- **Space settings** > General > **Git accounts** sets the account clones into that space start on.
- A repo that still needs an account marks which accounts can read it, in the sidebar pick menu and in Project settings.
- Removing an account that projects use lets you move each one to another account first, and shows who it will commit as.
- With two or more accounts, the sidebar shows the account's avatar on each project row.
- Tori's git now keeps your own `core.sshCommand` or `GIT_SSH_COMMAND`, and an SSH alias like `git@github-work:...` counts as the host it points to.
- Menus, selects and popovers grow in from where they open. Buttons press in a little when clicked.
- Checkbox ticks and radio dots scale in when you check them.
- One highlight slides between rows in menus, selects, the `@` and `/` lists, the model picker, the omnibox and the sidebar, instead of each row lighting up on its own.
- The send button fades to gold once you start typing. New attachments and queued messages pop in.
- New transcript rows rise in as they arrive, the busy dots breathe while a turn runs, and code block buttons fade in on hover with a check after copy.
- Permission prompts are a plain card with the answers in a footer. "Waiting for approval" stays gold. Questions from the agent lost the gold frame too.
- Approval asks for opening or merging a PR are cards now, and the answer you press stays highlighted until the ask clears.
- The selection toolbar is a rounded pill with icons.
- Shadows in the light theme are softer.
- Mermaid diagrams sit on a dot grid, with rounded boxes, edge labels in small chips and colours that follow the theme for every diagram kind.
- A long chat no longer makes the whole app lag while its agent runs tools. Each tool call used to re-scan the entire transcript several times, so the cost grew with the length of the session.
- Build output a project gitignores (a Storybook build, for example) no longer triggers file tree, git and checkpoint refreshes.
- Setting Terminal font family to SF Mono in Settings > Appearance now sticks. Before, it went back to JetBrainsMono Nerd Font Mono the next time settings loaded.
- When a backup can't be restored as a whole because the branch moved on since, the message now says to open a file from the backup and copy back what you need. It used to point at a one-file restore that didn't exist.
- Removing a worktree now also deletes the backstops Tori saved for it, so they stop piling up in the repository.
- Chats in the sidebar's Chats section show the agent's icon (Claude, Codex and so on) once the first message is sent
- A chat opened from the Chats section keeps its tab: it has no close button, stays first in the tab bar and can't be moved to another pane. Forks opened beside it still close as usual
- Settings > Chat: new **Show the read aloud button** and **Show the plan** switches, both on by default
- Settings > Chat: new **Timestamps** setting to show when a prompt was sent and a reply finished (Prompts, Replies, Prompts and replies, Off). Defaults to Prompts. Times read like "Today at 2:32 PM", hover for the full date
- macOS 26.1117.0-beta ships; Android 26.1117.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1112.0-beta

- After a reload, opening a chat from the sidebar shows its tab again instead of the conversation with no tab
- The Artifacts sidebar lists a long chat's attached files right away, and selecting that chat no longer drives CPU to 500%
- macOS 26.1112.0-beta ships; Android unchanged at 26.1110.0-beta; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1110.0-beta

- The pull request tab's header follows GitHub: the title with its number (click the number to open it on GitHub), an Open/Draft/Merged/Closed pill, who opened it and when, the base and head branches with a copy button, and the size with GitHub's five-square bar
- The Pull Request panel uses the same header, with the size bar moved to the Files header
- Branch names in the pull request header are never cut short, a long one wraps instead
- A pull request's description renders like a markdown file preview: diagrams and copy buttons on code blocks work there too
- Markdown preview follows GitHub's typography and spacing, sits on the same background as other files, draws dividers as a thin line and task list checkboxes bigger with a clear tick
- The pull request tab no longer has the review form, **Finish review** opens the panel's **Review** tab instead
- On your own pull request the review form drops Approve and Request changes, the button says **Comment**
- Start a Topic from an issue, issue branches stay short, and forgetting an issue's branch forgets the issue
- The red close button hides the window again
- macOS 26.1110.0-beta ships; Android 26.1110.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1109.0-beta

- Fix the Pull Request pane reloading, and the app stalling, while an agent edits files in the worktree, and reloading on every scheduled fetch even on a branch with no pull request
- Fix the Graph tab re-reading the log on every save instead of on a new commit
- The "Thinking" and "Reading ..." labels in a chat now pulse instead of sweeping a highlight through the text
- The plan card is the last thing above the input now, below asks and the lane strip, and opens folded to its count on the input's edge; the list is a hover away and the card one click
- The plan card no longer says "Not updated this turn" and stops its spinner during a turn that is running tools; it dims only when the agent has stopped
- Click the sync chip in the title bar for a menu of what you can do from there: **Push**, **Publish**, **Pull**, **Pull (Rebase) and Push** on a diverged branch, **Reset to Upstream** after a force push, **Merge main** when the base moved on and nothing would conflict, and **Continue**, **Skip** or **Abort** for a stopped rebase or merge. **Fetch** and **Open Changes** close the list
- The sync chip says when a push, pull, fetch, reset or merge is running, and shows **rebase in progress** while one is stopped
- Pull and Reset to Upstream refuse while an agent is mid-turn in the worktree, and ask when Tori can't tell, like Discard and Rebase
- A failed Fetch from the Changes menu or the palette now says why, instead of saying **Fetched.**
- Drag a project up or down in the sidebar to reorder it. Each space keeps its own order, and a new project shows up on top.
- The drop line while dragging a project or branch is now one thin line between the two rows, and it no longer shows next to the row you are dragging.
- A branch can be dropped right after a group, even when the group is last in the list.
- macOS 26.1109.0-beta ships; Android 26.1109.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1108.0-beta

- Each space has its own **Space settings**, opened from the space menu, with **General**, **Cards**, **PR lanes** and **Branch line** sections. Card colours, PR lanes and the branch line are set per space, and **Reset to defaults** puts a space back on the defaults.
- Settings > Sidebar is gone. **Space tiles** moved back to Settings > Appearance.
- The View options menu is folded into the space menu, which now has **Collapse all** and **Expand all**. **Move folder here...** is gone from the space menu, since the **New in** dialog already moves a folder in.
- The space and project menus (the ... button) open down and to the right of the button.
- **Card colours** is **Colourful** by default, and card tints are softer.
- Pick a group's colour from a grid of 17 swatches.
- Group headers no longer have an icon, and their titles look like the **PROJECTS** heading.
- A collapsed group shows its sessions' status on its header.
- Sidebar rows have square corners, and a selected branch inside a PR lane looks the same as one outside it.
- The sidebar's resize handle no longer takes up space next to the sidebar.
- In Settings > Projects, every project is in one list grouped by space, with **All**, **Trusted** and **Not trusted** filters and a shield button to trust or untrust each one. A project trusted through a parent folder says which folder.
- **Other paths** is replaced by a notice when trusted paths no longer belong to any project, with **Forget them** to remove them.
- The **Move to space** dialog is tidied, and its worktree folders are shown relative to the project.
- Space and project settings titles read "Name . space" and "Name . project".
- macOS 26.1108.0-beta ships; Android 26.1108.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1107.0-beta

- **Settings > LSP** shows every language server in one list, the **Ready**, **Installable** and **Manual** tabs are gone. **Search** still filters it.
- **Remove pack** on a language server or debugger also removes the copy Tori downloaded for it. A pack whose server came from your own toolchain runs its uninstall command first, then removes the pack. A card shows one trash button instead of two.
- **Browse packs** is now **More**, in each section's title row.
- In **Appearance**, **Update pack** and **Remove pack** sit next to the theme picker for the selected theme only. Before, every installed theme pack squeezed into that row and the names wrapped letter by letter.
- Setup checks the base folder you pick. When some projects aren't in a space, it lets you pick a space for each one, add new spaces, and hide top-level folders that aren't spaces. Projects you don't group are attached to Home.
- When Tori can't use a folder, setup says why and offers **Choose another folder**, **Create a new folder** or **Use ~/tori_projects**.
- A git repository at the top of the base folder no longer shows up as a space. A banner above the space strip lists projects that aren't in a space, with **Sort into spaces** and **Attach to Home**.
- **Sort projects...** in Settings > Advanced opens the same grouping view over your current base folder.
- **Move here** in a space's New in dialog, and **Move folder here...** in the space menu, move a folder from anywhere on the same disk into the space.
- **Move to space...** in the project menu moves a Home or space project into another space.
- When you move a plain clone, **Convert to worktree layout** is ticked by default. It converts the clone after the move, with worktrees for the checked-out branch and the default branch. Ticking it trusts the folder.
- If a move gets interrupted, the sidebar shows **Resume** so you can finish it.
- Drag a branch up or down in the sidebar to put a project's branches in your own order. New branches land at the top, and the default branch stays first.
- Group branches into named cards: drop a branch onto the middle of another, or pick rows with Cmd-click or Shift-click and press Cmd+G. Right-click a group to rename it, give it a colour, or ungroup it. A group stays until its last branch is removed.
- PR lanes sort each project's branches into Working, In review, Reviewing and Done by pull request state. You can give a state its own lane, fold Reviewing into In review, and set it all per space. Lanes are off until you turn them on in Settings > Sidebar, in the View options menu, or on the first run Space step.
- A branch that changes lane moves to the top of its new lane. Lanes can be parked into one row, and In review, Reviewing and Done start parked.
- Card colours: Subtle keeps every lane and group card neutral, and Colourful tints lanes by state and groups by their own colour.
- The second line under a branch can show everything (Full), just the pull request (PR only), or nothing (Off). In Full, you pick which facts it shows.
- A pull request number is now coloured by where its review stands: blue when open with no review, red when changes are requested, orange when your review or a re-review is asked for, green when approved, and purple when merged. A conflict with the base shows as its own red count next to the number.
- The View options menu (the sliders button in the sidebar heading) has PR lanes, the branch line mode, Collapse all (Cmd+Opt+Left) and Expand all (Cmd+Opt+Right).
- Space tiles moved from Settings > Appearance to Settings > Sidebar.
- The chat input feels smoother. No more second cursor for a moment when you delete fast, and the cursor lands at the end right away when you press Up for an earlier prompt.
- Typing in one chat no longer slows down other open chats.
- **Open the draft in the editor** now shows in a new chat too, not only after the first message.
- Fix Tori keeping the CPU and GPU busy, and the fan on, while any session on a visible sidebar row is working
- The worktree and branch icons no longer trace while a session works; the working mark beside them still moves, and the icon fills its nodes
- macOS 26.1107.0-beta ships; Android 26.1107.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1106.0-beta

- Tori now ships only the language servers, linters, formatters, themes and agents it needs itself: TypeScript, JSON, YAML, CSS and HTML servers, ESLint and oxlint, Prettier, oxfmt and Vite+, Tori Dark and Tori Light, and the five agents. The rest are packs on gettori.app.
- A pack's page on gettori.app has **Install in Tori**. It opens Tori and shows the pack in a dialog first: name, description, contributor, license, platforms, and where the request came from. **Cancel** has focus and Enter does nothing. Mac only for now.
- Opening a file no loaded server handles shows **Tori has a language server pack for this file**, with **Get**, **Not now** and **Never for this language**.
- F5 on a file with no debugger, or a saved run whose debugger is gone, offers the debugger's pack. **Format Document** on a file nothing formats offers the formatter's pack. Format on save stays quiet.
- If your theme isn't shipped with Tori anymore, Tori offers its pack when it starts.
- The **Add a language**, **Add a linter**, **Add a debugger**, **Add a formatter**, **Add a theme** and **Add an agent** lists are gone. Each of those panes has **Browse packs**, which opens the kind's page on gettori.app.
- A card whose pack came from the catalog has **Update pack** when there's a newer one, and **Remove pack**.
- The first launch after updating says once which packs moved to the catalog.
- A hint pack's install command (its first command in backticks) may only start `brew`, `cs`, `dotnet`, `gem`, `ghcup`, `go`, `opam`, `rustup` or `xcode-select`, same as its update and uninstall scripts.
- A file name in a chat reply, in inline code or in the text, opens with a click. A file in another worktree opens there. One outside every worktree opens in Tori if it's text, an image or a PDF, else in its own app.
- The right panel shows every tab. Right-click the tab strip to hide any of them.
- The pull request rule shows its triggers as switches under **Hand it to the autopilot when**, and says what it **Needs**: **Pull request watches** and **Autopilot**.
- The title bar shows an unpushed branch's commit count once.
- The selected tab gets an underline instead of a top bar and a wash.
- In fullscreen the title bar no longer leaves a gap for the traffic lights.
- Settings hints use the subtle text colour.
- The intro's history tabs and checkpoint card look like the Changes and Checkpoints panels they show.
- Project settings > General has a new **Issues** list: the repos this project's issues live in, one `owner/name` per line. Empty means the project's own repo. Each repo shows **Readable**, **No access** or **Issues off** for your account.
- In the add worktree dialog, the **Issue** tab takes `31`, `#31`, `tickets#31`, `gettori/tickets#31` or an issue URL. A number found in more than one repo shows a row for each, and a repo your account can't read is named under the list.
- The assigned issues in that dialog come from every repo on the **Issues** list.
- An autopilot issue source now picks its repo from the project's **Issues** list, and with no sources the autopilot picks up issues assigned to you in every repo on it.
- Fix Tori getting slow and laggy (typing in the chat input, animations) while agents are running, with the window, the daemon and the webview each using a full core or more
- A secret read or a verification mark on a session that is still working can show up to 10 seconds late now, it shows right away once the turn ends
- A boxed Claude session can no longer read Tori's tokens, `~/.ssh` or `~/.gnupg`.
- A fork's review worktree runs no project code: no setup, run, language server, formatter, debugger or agent config from the fork. Git still works there.
- A session can't start a child in a permission mode freer than its own.
- Tori's state files are written in one step, and a file that doesn't parse is never written over.
- Removing a worktree no longer deletes its ignored work silently: env files, keys, local databases and the like are listed, and the button becomes **Remove anyway**.
- Only a session's owner can answer its questions, wait on it or stop it.
- A network connection has five seconds to authenticate, and at most four connections may wait unauthenticated.
- Pairing a phone now needs a tap on **Pair** on the phone and **Allow** on the Mac.
- Releases are built with no signing secret in reach and signed in a separate job.
- Only Tori's own code can be the window or attach to a terminal tab.
- An approval asked from a terminal tab shows over that tab, and one from a shell outside Tori opens a dialog, with **Reject** focused.
- From a terminal tab or a shell outside Tori, opening, reviewing, pushing or merging a pull request, `tori attach`, and starting a session in a mode that runs tools without asking now wait for your **Approve** in Tori. `tori` asks for the card itself and prints `tori: waiting for approval in Tori`.
- A worktree in the middle of a rebase, merge, cherry-pick or revert shows it on its row: the icon turns amber, a rebase shows the branch being rebased instead of (detached), and a chip says **Rebasing 3/7**, or **Conflict 3/7** with how many files are conflicted.
- Removing a worktree that has uncommitted changes, an operation in progress or commits no branch holds keeps a copy of its commits and files for 30 days. The remove dialog says so, and lists ignored files and files over 50 MB that the copy does not hold.
- **Restore deleted worktree** in the project menu brings a kept copy back in a new worktree, on its original branch when that is safe, otherwise on `<branch>-restored`.
- After a macOS update or a slow login shell, agents no longer fail to start with "No such file or directory" until Tori is restarted. When a start does fail, the error says whether the folder is gone or the program is not on PATH.
- macOS 26.1106.0-beta ships; Android 26.1106.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1104.0-beta

- New Topic in a space's menu (or the + on its Topics heading) makes a Topic that lives in that space's tree and holds only that space's projects.
- Move to... on the Topic menu moves a Topic between Topics and a space. A space that can't hold every member is greyed with the reason, like "api and web are in saga".
- Move to topic on a worktree lists its space's Topics first, then the ones in Topics, and New has a Where choice.
- Delete space now deletes the space's own Topics too, and the confirm lists them plus the Topics that lose members.
- A Topic whose space folder was renamed or deleted outside Tori shows in Topics with Keep in Topics and Delete.
- Phone: the Projects tab shows the space's Topics with a +, the Topics tab lists only Topics of no space, New Topic makes the branch from the name and has Where, and a Topic has Move to.
- `tori projects` prints the space on a Topic's line.
- The Topics tile and **Toggle Spaces / Topics** are replaced by **Home**, the first tile in the space strip, with a house icon. It lists the Topics that belong to no space. Right-click it for **Edit icon and colour**; it can't be renamed or deleted.
- Home's heading has a **...** menu like any space: **New chat**, **New topic**, **Attach folder...** and **Edit icon and colour**. Right-click the heading or the empty tree for the same menu.
- A Topic whose space folder is gone now offers **Keep in Home**. **Move to...** on a Topic lists Home first.
- **Attach folder...** uses a folder from anywhere on disk as a project, without moving it. Plain folders, clones and bare repositories with their worktrees all work.
- An attached project has a small arrow badge, shows its parent folder on hover, and ends its menu in **Detach...** (**The folder stays where it is**). Detaching never touches the disk.
- When an attached folder goes missing (drive unplugged, folder moved), its row says so and offers **Locate...** and **Detach**. It comes back by itself when the folder returns.
- **Remove project** now says **Deletes the folder from disk**, and its confirm shows the path tagged **Deleted**.
- Chats live in every space. `Cmd+N`, the **+** on the **Chats** heading and **New chat** in the space menu start one in the space on screen. The scratch buffer moved to `Cmd+Shift+N`.
- Chats are listed first, newest first, with **Rename...** and **Delete chat** on right-click. **Send to a new chat** in a chat starts the new one in the same space.
- With a chat selected, the right panel shows **Artifacts**: **Made in this chat** and **Added by you**. Click a row to open the file as a tab beside the chat.
- Deleting a space deletes its chats, and the confirm lists them under **Chats deleted with it**.
- Every space's tree reads Chats, Topics, then a **Projects** heading that is always there and collapses like the others. Each group shows six, then a **N more** row with the status of what it hides. Anything open, selected or busy stays in the list. Filtering shows every match.
- Group headings have more room above them, bigger chevrons, and show their count only while collapsed or filtered.
- **Delete...** on a Topic is now one dialog: a table of its repositories with a **Worktree** and a **Branch** tick each. Clean and merged rows start ticked, and a tick that would lose uncommitted changes or unpushed commits says so on its row.
- **When a chat needs a worktree** moved from the Topic menu to Settings > Integrations > **Topics**, one setting for every Topic.
- Pressing Enter on a menu item that opens a confirm no longer confirms it straight away.
- macOS 26.1104.0-beta ships; Android 26.1104.0-beta ships; browser extension unchanged at 26.1029.0; push relay unchanged at 26.1030.0-beta.

## 26.1030.0-beta

- Dictation now asks for the microphone the first time you use it. Before, macOS refused it without asking, Tori never showed up under System Settings > Privacy & Security > Microphone, and there was no way to allow it.
- Pull request tools answered by the daemon (`pr_create`, `pr_push`, `pr_merge`, `review_submit`, watching a pull request) no longer say not signed in with a GitHub account signed in. Signing in or out in the window reaches the daemon without a restart.
- Claude chats show their plan above the composer now, same as Codex and the other ACP agents. Claude publishes it through Tori's new `plan_set` tool and updates it as each step starts and finishes.
- New MCP tool `plan_set`: a chat sends its whole plan, each step pending, in progress or completed, and it replaces the card. An empty list hides it.
- Clicking the selected tab under Changes or Files in the right sidebar collapses or expands that section, same as the chevron.
- Selected text in the composer is easy to see now: it uses the same highlight as the rest of the chat.

## 26.1029.0-beta

- `tori wait <id>` waits for a session and says why it came back: idle, asking, needs you, limited (with when the limit resets), ended or timeout. `tori session wait` still works and prints the same.
- `tori check <id>` shows the verification verdict of a session's latest code turn, the checks it ran, and how many files and lines it changed overall, counting only its own files.
- `tori handoff <id> --to <agent>` starts a new session of another agent in the same folder with a brief of the old one's work, and closes the old one once it's idle. A chat can hand itself over and still finish its turn.
- `tori loop --prompt "..." <entries>` queues one autopilot ship item per entry, or one per line from stdin. `{item}` in the prompt is replaced by the entry. An entry already open is skipped.
- The same four are MCP tools: `session_wait`, `session_check`, `session_handoff`, `autopilot_loop`. A worker gets `session_check` only.
- Agents in Tori are told to use Tori's tools instead of the shell when there is one: `worktree_new` over `git worktree add`, the pull request tools over `gh pr`. Claude reads this when it connects to Tori's MCP server.
- Install in the update notice now updates Tori in place for every install, not only Homebrew ones. It downloads the build for your Mac, checks it is signed by Tori's team, passes Gatekeeper and is the right version, and then offers Restart to update.
- The update notice no longer goes missing: Tori checks on launch and every six hours, and a found update stays shown until you install or dismiss it.
- New one line install: `curl -fsSL https://raw.githubusercontent.com/gettori/tori/main/install.sh | sh`. It picks Apple Silicon or Intel on its own, even from a terminal under Rosetta.
- Tori moves from alpha to beta.
- New **Permissions** tab in the Inbox: every waiting permission prompt in one place, grouped by project and command. **Always allow for all** answers every worker asking for the same command at once, **Deny** stays per prompt.
- The phone app has the same **Permissions** tab. Its first Inbox tab now reads **Since**.
- On Codex, OpenCode and the other ACP agents, **Always in this project** now sends the agent's own allow always answer, and **Allow once** sends allow once. Before, Tori sent whichever allow the agent listed first.
- A branch's row in the sidebar shows what work on that branch has cost, across every worktree and the main checkout.
- An autopilot worker's card shows what its item has cost so far, retries and second opinions included.
- The pull request panel shows what the pull request's branch has cost.
- Agents that report no cost (Codex, OpenCode and the other ACP agents) show their turns instead of dollars, with **no cost reported** on hover.
- New setting **Stop an autopilot item after** in Settings > Chat > Spending. A project or a single item can set its own ceiling by telling the autopilot.
- A queued or proposed item from an issue shows what it will likely cost under **Waiting at the dock**. It shows **no history yet** until five items of the same size have finished in the project.
- `tori budget --item <id>` and `--pr <n|url>` print what an autopilot item, its issue and a pull request cost.
- A turn that ends with no window open now counts toward the chat and project spend ceilings.
- A repo can propose setup, run and teardown commands, a port count and verification commands for its worktrees in `.tori/project.json`. Nothing in it runs until you accept it, and Tori asks again when the file changes.
- **Review** shows each field the repo proposes, and a diff against the version you last accepted. **Accept** offers **Run setup now**.
- Project settings > Tooling > **Repo proposals** lists the files you haven't answered and the ones you declined, with **Review** and **Accept**.
- Under a command you left empty, Project settings now lists the repo's accepted value with a **repo** mark and the worktrees that run it. Typing your own value overrides it.
- Plain git repos now have the setup, run and teardown commands in Project settings > Tooling.
- New **Ports per worktree** under Dev servers, to export fewer than ten ports.
- `tori worktree new` prints `proposal <state>` on stderr when the new worktree has a file, or the project is untrusted.
- `.tori/project.json` is checked against a schema in the editor.
- **Read** on an assistant reply, on a selection in the chat or a PDF (the toolbar that used to hold only **Quote**), or from the command palette reads the text aloud. The paragraph being read is highlighted and a chip offers stop and speed.
- The first Read offers a voice to download: **Smaller** (107 MB) or **Larger** (340 MB), the natural voice with 28 voices, or **Fastest** (60 MB), which starts quickest with eight voices. The Mac's own voices are no longer used.
- Code in a reply is read the way a developer says it: file paths, versions, flags, key chords, units and the common tools and acronyms. Code blocks are skipped with a word. A word Tori does not know is spelled out, or said by espeak-ng once it is installed from the new **Pronunciation** row.
- Settings > Chat > Read aloud: **Voice size**, **Pronunciation**, **Voice** with a play button, and **Speed**, which the chip's speed button shares.
- A waveform button on the composer, **Dictate a message**. Press it and a live waveform covers the box while you talk; press again and it ripples while the words are worked out, then they land at the caret. The first press offers a model to download: **Moonshine** (67 MB) or **Parakeet** (661 MB, by NVIDIA, CC BY 4.0). Escape drops a recording.
- Settings > Chat > Dictation: **Model** with Change and Delete.
- Tori asks for the microphone the first time you dictate. A refusal, or a microphone macOS gives only silence, stops the recording with a notice pointing at System Settings.
- Read aloud and dictation run on Apple Silicon Macs only. On an Intel Mac their buttons and commands are not shown, and Settings > Chat says **Needs an Apple Silicon Mac** under each.
- Settings > Chat > Spending: **Show what work costs**. Off hides the cost on a branch row, an autopilot card, the pull request panel and a waiting item's estimate. Limits still apply.
- **New side chat** in the session menu opens a read-only copy of the chat in a drawer on the right. It knows everything the chat knows up to that point and works while the chat is mid-turn. Open several; each is a tab, **Side 1**, **Side 2** and so on.
- A side chat cannot write files or change anything else. It runs in plan mode on Claude and read-only mode on Codex, has no mode picker, and is closed if the agent leaves that mode. Every permission ask is denied, Claude gets no shell commands at all, and only Tori's tools that read are allowed. Questions still reach you.
- **Send to chat** under a side chat's finished reply sends it to the main chat as your next message, starting with **From a side chat:**. If the main chat cannot take it, the reason shows next to the button.
- What a side chat spends counts toward the main chat's spending limit and its autopilot item. Once the two together pass the limit, both stop.
- Side chats count toward the number of chats running at once, but not toward the notice about two chats in one worktree.
- The session menu lists a chat's side chats under **Side chats**. Closing a side chat ends it but keeps it there as **Closed**; click it to reopen it, still read-only. Hover and click **x** to remove it. Side chats, open and closed, come back after a relaunch.
- Codex chats get side chats when Codex has said it can fork a session.
- The session menu is now a list of rows with icons, like the other dropdowns. **Last turn** and **This chat** show the cost on two lines.
- **Session details** opens beside the menu: the account, MCP servers with a status dot and how many are connected, skills grouped by plugin, plugins with versions, and agents and chat capabilities folded. The menu row already says how many servers need a sign-in.
- The composer bar's buttons sit closer together.
- Fixed: with more than one Claude account, the usage of one account could show under another, so both showed the same numbers.
- **Read usage from Anthropic** on each Claude account in Settings > Agents reads that account's usage from Anthropic, so every window updates without a chat running. The login it reads lasts a few hours between refreshes, and any chat turn on that account refreshes it. macOS may ask to allow it.
- **Extras** is its own chip and box now, showing what extra usage has spent of its cap, for example $2.44 of $100.00. Before, it sat under the model chip, so a plan without a model week showed an **Extra** chip that switched something else.
- The chips in settings use full names, **5 Hour**, **Week**, the model name, **Other** and **Extras**. The titlebar keeps the letters 5H, W, F, O and E. Each chip's tooltip says what it measures.
- A **Breakdown** box on the account shows how the week splits across Claude Code, Chats, Cowork and Other, when Anthropic reports it.
- In Settings > Agents, clicking anywhere on an agent row opens it, and clicking anywhere on an account's head expands it.
- **Fetch**, **Pull**, **Pull (Rebase)**, **Push**, **Force Push**, **Reset to Upstream** and **Stash All Changes** in the Changes menu show a toast when they finish.
- The chat input is an editor now. Code blocks get highlighted in their own language, and bold, italic and inline code are styled as you type
- Attachment names in the message (`[Image 1]`, `[PR 412]`) can be dragged anywhere in the text, even into the middle of a word. A caret shows where it lands, and hovering one highlights its attachment above the input
- Backspace removes an attachment name in the message in one go
- Picture, PDF and file attachments sit in a grid of same size tiles, notes and links in a grid of same size pills, never on the same row
- Click an attachment to preview it. Pictures, PDFs and code open in a dialog, with Open in editor for files and Open on the forge for pull requests
- Attachments, queued messages, subagents, background tasks, the plan and the ask card all have a tooltip that says what they are
- A sent prompt shows the way the composer drew it, read only: attachment names in the text, its attachments above, and a preview on click
- A picture's preview fits the picture, and a pasted picture no longer shows as a broken image
- Queued messages use the same pill grid, with Send now and Discard on the line above
- The plan card lines up with the input box, keeps the current step in view in a long plan, and shows the working spinner when folded
- Typing `/` in the middle of a message offers your skills (Claude). Commands still work only at the start
- A `/command` at the start and a `/skill` in the middle show in the brand color
- Settings > Chat: Read aloud now lists Voice and Speed first, and "Voice size" is renamed to "Voice model".
- Voice model and dictation Model show the model name and its size, with icon buttons to change or delete it, and a cancel button while it downloads.
- Pronunciation shows whether espeak-ng is installed, and its hint says what happens in that state.
- The Voice picker shows the default voice when the saved one isn't in the current voice model, instead of showing blank.

## 26.1022.0-alpha

- When a Claude account's login has expired, the chat error now has a **Sign in again** button, so you don't need to sign out and back in from Settings.
- Autopilot schedules: `tori autopilot schedule add --name <text> --cron <expr> --prompt <text>` (or `--issue <key>`) queues a ship item for the autopilot at each cron time, in your Mac's local time. Every pull request, review and merge still waits for your approval.
- A time your Mac slept through runs once when it wakes, never once per missed time.
- A schedule runs one at a time: while its last run is still open, the next time is skipped and the open item says so.
- After three failed runs in a row a schedule pauses and the autopilot tells you. Resume it from **Tide table** in the Cockpit, or with `tori autopilot schedule resume <id>`.
- The Cockpit lists your schedules under **Tide table**: when each runs next, what its next time is waiting on, and how the last run went.
- `tori autopilot schedule list` and `remove`, and the same tools over MCP.
- New in Project settings > Automations: **When a watched pull request needs work**. Tick **A review requests changes**, **A check fails** or **It conflicts with its base**, and once the watching chat is closed, the autopilot gets the fix as work under the project's contract.
- **At most per hour** caps a rule (3 by default). Past that the rule pauses until you resume it in the Cockpit.
- The Cockpit lists **Pull request rules** under the Tide table, with how many it filed this hour, and **Resume** on a paused one.
- New **Push** decision card: the autopilot pushes a fix onto an existing pull request's branch only after you approve that exact commit. Never forced, and refused for a fork's pull request.
- New in Project settings > Automations: **Keep fixing until checks pass**. Turn on **Push fixes without asking** and the autopilot pushes fixes to its own pull requests in that project without a **Push** card.
- **Attempts** (3 by default) caps the pushes per pull request. After that every push asks you again.
- **Stop when a person reviews or comments** (on by default): once someone comments or reviews, every push asks you. Bots and approvals don't stop it.
- A failed GitHub Actions job is rerun once before the autopilot hears about it, so a flaky test costs nothing.
- When the checks pass and GitHub says the pull request can merge, the autopilot raises a **Merge** card (squash, at the commit that passed).
- The Cockpit shows a fix-loop item's fixes against its attempts, like **fix 1/3**, and who stopped the loop, like **fix 1/3, stopped by @ana**.
- An autopilot or worker stopped at its spending ceiling gets no more turns from the autopilot until you raise or clear it.
- New MCP tool `pr_check_log`: the last 300 lines of a failed Actions job's log, or another check's summary and link.

## 26.1021.0-alpha

- New **Sandbox** setting in Project settings > Tooling > Execution: **As me**, **Boxed when unattended** (default) or **Always boxed**. A boxed Claude session runs its shell in Claude's sandbox, with writes only in the project and network only to the allowed domains plus the project's git host. A boxed Codex chat stays in read-only mode, and a boxed Codex tab starts with `--sandbox workspace-write`.
- A session nobody is watching can't run the commands in Settings > Projects > Unattended sessions > **Never run unattended** (cloud, infra and database CLIs and forced pushes by default). The agent is told why, and the session shows **Had a command blocked while you were away** on its dot, in the tray and in the Inbox.
- Settings > Projects > Unattended sessions > **Allowed domains when boxed**: where a boxed Claude session's shell may connect. Defaults to the main package registries.
- Somebody counts as watching when the Tori window is on screen with the Mac unlocked and used in the last 10 minutes, or the phone app is open and connected.
- Each Claude terminal tab now gets its own settings file, removed when the tab closes.
- New **Show dev server links** in Project settings > Tooling > Dev servers, off by default. When on, a dev server running in the project shows up as a link: `:5173` on the worktree's row in the sidebar, and `localhost:5173` at the top of **Scripts**, with **Open in browser** and **Copy URL** on right-click. A server counts for the worktree its process runs in. Works for bare repos, normal clones and plain folders. Links refresh on focus, a few seconds after a terminal goes quiet, and when the run command starts or stops.
- Every terminal tab, chat session and setup command in a checkout gets `TORI_PORT` and `TORI_PORT_1` to `TORI_PORT_9`, a block that stays the same for the life of the worktree. Pass it to your server, like `vite --port $TORI_PORT` or `PORT=$TORI_PORT next dev`. Removing the worktree frees the block. Tori does not set `PORT`.
- **Run command** in Project settings > Worktrees: a play button on each worktree row starts it, a square stops it. Also **Start the run command** and **Stop the run command** in the command palette, and a **Run command** row at the top of Scripts with **Show log** and **Stop**.
- Stopping a run gives it 5 seconds to clean up before it is ended, and starting it again while it stops waits for the old one, so two servers never fight over a port.
- Removing a worktree stops its run command, quitting Tori stops all of them, and after a crash the next launch stops what was left running.
- A run that exits on its own with an error shows a toast with **Show log**.
- **Teardown command** in Project settings > Worktrees: runs before Tori removes a worktree (Remove worktree, automatic cleanup, promoting an attempt, removing a Topic member). The row shows **Tearing down** while it runs. If it fails or runs past 2 minutes the removal still goes ahead, with a toast.
- Automatic worktree cleanup never removes a worktree whose run command is running.
- The **Setup** section in Project settings > Worktrees is now called **Commands**.
- The About box opens at its final height instead of jumping when the version loads.
- New browser extension for Chrome, Edge, Brave and Arc, from the Chrome Web Store. A localhost tab served by a worktree gets a dot in its space's colour on the toolbar icon, hovering names the branch and project, and tabs can be grouped by branch (Group tabs by branch in the options, on by default).
- Settings > Browser installs the browser host, has a Get the extension button that opens the store page, lists the browsers Tori found with Install again and Revoke, and says Connected once the extension has reached Tori since the last Install. When the extension and Tori are too far apart in version, it says Update the extension or Update Tori instead.
- The extension opens a welcome page on first install with the connection check, what the toolbar icon means, the pick shortcut and a link to the docs. Settings live on an options page: Group tabs by branch, Screenshots, Console and network, Shortcut and Connection.
- Pick and comment: click the Tori icon or press Ctrl+Shift+C (Alt+Shift+C off the Mac) on a worktree tab, then click an element or select text and write what should change. The tray lists the comments with numbers matching markers on the page. Send them to a live chat in that worktree, open them as a new chat draft in Tori (nothing runs until you press Send there), or Copy as Markdown. After a send, Show in Tori brings the window to that chat.
- Each comment carries the element's HTML, the CSS rules that style it with their file and lines, screenshots of the page and the element, and where it lives in the code: the component chain and props for React (Next too), Vue 3 and Svelte, and the file and line with code-inspector-plugin in the app's dev build. When a comment has a component but no line, the tray and Files > Scripts offer the one line plugin config with a Copy.
- Password fields, fields with `autocomplete="off"` and fields marked `data-sensitive` are blanked in what is sent and hidden in screenshots. A prop named like a password, secret, token or key is sent as `[redacted]`.
- The page log: from the moment a localhost page loads, the extension notes console errors and warnings, uncaught errors and rejections, requests that fail or answer 400 or more, and the Vite or Next build overlay. A send adds what came after the last send as a Page log section. The Console and network option turns it off.
- The toolbar icon counts the page's own errors you have not sent yet: uncaught errors, build errors, and requests to the page's own server that fail or answer 500 or more. In the tray, the Page log line opens a checkbox list, so you send only the entries the agent needs.
- New Tori panel in the browser's DevTools: the same list, plus failed requests DevTools saw with their request and response bodies, which go to the chat only for an entry you open. **Comment on selected element** opens the comment box on the element selected in Elements.
- Project Settings > Worktrees > **Open the browser when a server starts**, on by default: when the run command's server starts listening, its first port opens in the browser, the `$TORI_PORT` one when there are several.
- Project Settings > Worktrees > **Start the run command when a worktree is created**, off by default: a worktree you create from the sidebar starts its run command once setup finishes without an error.
- With the extension installed, clicking a port in the sidebar or in Scripts, or a run opening its server, brings the tab already on that port to the front instead of opening another. The port chip is amber while the extension is connected.
- `tori ports` lists each worktree's dev servers (`--json` for scripts), and `tori open --browser [branch]` opens a worktree's dev server. Agents get the `ports_list` and `worktree_at` tools.
- A server listening on a port of the worktree's block gets its link even when it runs somewhere else, so a Docker container published on `$TORI_PORT` shows up in the sidebar and in Scripts.
- The play and stop button on a worktree row only shows while the pointer is on the row.
- An open pull request's number on a branch row is coloured for what it needs: rose when your review is requested, orange for changes requested, red when it would conflict with the base, green when approved, grey otherwise. The review icon and the conflict icon on rows with an open PR are gone; hover the line for the conflicting files.
- On the repository's default branch, a pull request shows as a release, `-> stage #8020`. It stays grey when approved and shows for a day after it merges.

## 26.1017.0-alpha

- A pull request that is one layer of a GitHub stack shows its place on the branch's second line, like `2/3`, and the hover says which branch the stack targets.
- When two or more layers of one stack are local, the project card gathers them under a **Stack** row with `3 PRs -> main`, top layer first, with the trunk at the bottom. Click it to collapse it; following a link or a notification to a layer opens it again.
- A stack counts as one row against the six branches a project card shows before **N more**.
- Closing the window hides Tori instead of quitting it. The menu bar icon keeps listing your sessions and Mac notifications keep coming. Click Tori in the Dock, or Open Tori in the menu bar icon, to bring the window back.
- Quitting is Cmd+Q, or Quit Tori in the Tori menu or the menu bar icon. It still asks first.
- Unsaved edits are stashed when the window hides too (with Keep unsaved edits across a quit on), so they come back even if Tori gets ended while hidden.
- The Mac app has the current macOS window buttons and scrollbars again, instead of the old style in the last release.

## 26.1016.0-alpha

- The tray groups sessions under **Needs you**, **Working** and **Idle**,
  says why a session is waiting, and ends with **Open Tori**, **Next Waiting
  Session**, **Show Inbox** and **Quit**. Clicking a session brings Tori
  forward on that session's space, project and worktree.
- The number of sessions waiting on you shows beside the tray icon. Settings
  > Notifications > **Show the needs you count in the menu bar** turns it
  off.
- The menu bar is Tori's own. **Tori** gains **Settings...** and **Check for
  Updates...**, **Help** links to the docs, the shortcut sheet, the changelog
  and a new issue, and **File**, **Edit**, **View**, **Go**, **Session** and
  **Window** list the commands under the names the palette and the Cmd+/
  sheet use. A menu item shows its shortcut only when that key works
  everywhere; keys that belong to one place (Cmd+S in the editor, Cmd+, in
  the agent picker) still work there.
- Some command names are shorter: **Toggle Sidebar**, **Close Tab**, **Stop
  Turn**.
- Tori is signed with a Developer ID and notarized by Apple, so it opens like any other app. No more **Open Anyway** or `xattr -cr`.
- One DMG per Mac: `Tori_<version>_aarch64.dmg` for Apple Silicon, `Tori_<version>_x64.dmg` for Intel. Homebrew picks the right one.
- The Android APK is built for 64-bit ARM only.
- **About Tori** opens a new dialog with the version and the build it came from. Click the version to copy it, handy for bug reports. It also links to the website, docs, release notes and GitHub, and can check for updates.
- Clicking a worktree no longer opens a new chat every time. A chat opens only when you create a worktree.
- A new topic is selected right after you create it, with a chat ready to type in.
- **Move to topic...** switches to Topics and selects the topic you moved the worktree into.
- Tabs open in a worktree move with it into the topic. Chats already running keep working in that repo, and the move dialog tells you when that's the case.
- Removing a worktree selects a nearby worktree instead of leaving nothing selected, and the Changes panel no longer fills up with deleted files while it goes.
- Skipped checks show as a grey count next to the checks score on the branch line, and get their own group in the pull request's Checks tab. The score only counts checks that actually ran.

## 26.1015.0-alpha

- Sessions and terminals now run in `tori daemon`, a background process that
  outlives the window. Quitting Tori leaves shells and chat turns running,
  and a relaunch reattaches them with their screen. The socket, the
  autopilot, needs-you and Remote live there too, so `tori` commands and a
  paired phone keep working with the app quit.
- On a release build the daemon runs under launchd, so it starts at login
  and comes back after a crash. An update waits until no session is working
  before it replaces the daemon, with a button to restart now.
  `tori daemon --uninstall` removes it and keeps it off.
- Quitting asks first, Cmd+Q included, and says sessions keep running.
  **Also stop running sessions** stops the daemon as well. A quit with
  nothing unsaved no longer waits five seconds first.
- `tori attach <session|tab>` opens a tab the daemon holds in any terminal,
  and `Ctrl-\` detaches. Settings can put the `tori` command on your PATH for
  terminals outside Tori.
- Ctrl-C on a command that floods its terminal lands right away instead of
  behind minutes of output.
- The Mac stays awake only while a phone is connected or a session is
  working, not for as long as Remote is on.
- The Inbox opens from the top bar as a panel, and only when you open it. It
  no longer opens by itself at launch or after you have been away.
  **Mark reviewed** shows a spinner and drops the row once the mark is
  stored.
- The review rule in Project settings > Automations can pick the agent,
  model, effort and mode its review runs on.
- A review worktree is named after its pull request's branch instead of
  `pr-<number>`.
- Files the editor can't show open in their default app: **Open in Default
  App** in the file tree and on the editor's banner, and an Open in browser
  button on an HTML tab. Only documents and media open this way, never a
  program.
- A merged worktree branch is no longer called unpushed once its remote
  branch is deleted.
- Adding a worktree opens one chat draft, not two.
- rustls is updated to 0.23.46 for RUSTSEC-2026-0346 to 0349.

## 26.1013.1-alpha

- Picking a pull request from the orange mark on a project row makes its
  review worktree again. The click failed without a word and no worktree was
  made.
- Tori no longer slows to a crawl with Project settings open. The second
  opinion picker saved settings in a loop, and each save also asked GitHub
  about any project watched only for its review rule.

## 26.1013.0-alpha

- The orange pull request mark on a branch now means it is your move. Your
  own pull request lights for a failing check or changes requested, as
  before. Someone else's lights only while it asks for your review, so a
  pull request you already reviewed goes quiet until the author asks again.
- A project row shows an orange pull request mark when pull requests are
  waiting on your review with no worktree yet. Click it to pick one and
  Tori makes its `pr-<number>` worktree.
- Project settings has an Automations section. **When your review is
  requested** can create the review worktree by itself, or create it and
  start a background chat that reviews the change and ends in a verdict for
  you to read. With the review, a push moves a clean worktree to the new head
  and the same chat is told what changed. Nothing is posted without you, and
  it pauses past its hourly limit. With the autopilot on, the review lands in
  the autopilot's queue for your approval.
- A review worktree for a pull request whose branch is in the same repo now
  tracks that branch, so the author's pushes show as commits to pull and the
  Changes panel's **Pull** brings them in.
- Settings > Integrations: **Fetch every** is now **Git fetch every**, and
  says that pull request status refreshes every 2 minutes whatever it is
  set to.
- A turn that only touched files no check reads, like a gitignored
  `.scribe/plan.md`, markdown, images, fonts or a `LICENSE`, no longer reads
  **Unverified** forever. It gets no badge, and a turn that also changed code
  is judged by its code edits alone.
- A check in a later turn now settles the turns before it. Ask for
  `cargo test` in its own prompt and the turn that changed the code turns
  **Verified** or **Checks failed**, with a tooltip that says it was checked
  in a later turn. This holds live, in a reopened chat, on older history and
  after a restart.
- The secret file mark no longer fires on code. A command names a secret only
  when that file exists, looked up from the session folder and any `cd`
  before it, so `r.key` in code an agent writes through the shell is left
  alone.
- The secret file mark names the file, as in **Read .env** or **Command named
  server.key**. Click it to see each file, open it, see what read it or the
  command that named it, and jump to that call with **Show call**.
- An Inbox, on Cmd+Shift+X or the strip button, with three tabs. **Since you
  looked** lists what finished while you were away (turns, lines changed and
  the verdict), pull requests opened, merged or failing, and usage limits hit
  and resumed. When it has something, it opens by itself at launch and when
  you come back after four hours. **Needs you** keeps the day's approvals,
  questions and finished turns, answered ones dimmed. **Review** lists
  sessions with unreviewed work, riskiest first, scored on secret reads,
  failed or missing checks, blind edits, deleted tests, risky paths,
  dependency changes, scope drift and conflicts. **Mark reviewed** clears a
  row until new work lands.
- The phone has the same Inbox, with Approve and Reply on review cards.
- **Second opinion**: another agent reads a session's work since its review
  mark, read-only, and its findings land as held comments in the diff. Start
  it from the worktree menu or an Inbox row. Its spend counts toward the
  project, and it won't start past the project's ceiling.
- Hunk comments are held and sent together. A comment from the diff tab or
  the session panel joins a list with a count, and one Send delivers them all
  to the chat as a turn, or after the current one. **Send hunk comments right
  away** in Settings > Editor brings back one at a time.
- The conflict radar. The mark for a branch that would conflict with its base
  now refreshes by itself after a fetch, a base change or a turn end. Files
  that live sessions in two worktrees are both changing get an amber mark on
  the branch row, the tab and History, and Checkpoints names the other
  branch. The autopilot
  sees both and holds the later of two overlapping items. **Watch branches
  for conflicts** in Settings > Chat turns it all off.
- **Project settings** in a project's menu opens one dialog for everything
  about it: name, space, icon and layout, worktree setup and shared files,
  agents, verification commands, trust, origin and default branch, format on
  save, and the autopilot contract. Settings has a Projects pane that lists
  them all.
- A plain clone can be converted to the worktree layout from its menu
  (**Convert to worktree layout**). The dialog lists what moves before
  anything runs, open tabs and terminals follow the files, and a conversion
  stopped halfway can be undone. New clones use the worktree layout by
  default, with a box to turn it off.
- **Move to topic** on a worktree row adds it to a Topic as it is, on its own
  branch, or starts a new Topic from it. Tori never deletes a branch it
  didn't create.
- Pull, Pull (Rebase) and Push say what they will do to the branch, with real
  counts. A push of commits that are already on the base under other hashes
  asks first and offers the rebase. A diverged branch refuses plain Push and
  gets a leased **Force Push** instead.
- A Topic's Changes tab shows each member's changed file count on its tab.
- The markdown preview keeps its place across a tab switch.
- The sidebar shows the right branch after a `git switch` inside a linked
  worktree. It used to keep the old one until a relaunch.
- Deleting a space accepts its name in any case.

## 26.1010.0-alpha

- Packs: every language server, linter, debugger, formatter, theme and agent
  is a pack, and Settings can add more from the packs catalog at
  gettori.app/packs. Each pane has an "Add a ..." button listing what the
  catalog has, who contributed it, and whether you have it already. The
  catalog is signed, and Tori refuses any file that does not match it.
- Your own config files now live in one folder, `~/.config/tori/packs/<kind>/`.
  Tori moves the old per-kind folders there on first start and says what it
  moved. A language server, formatter or theme file that reused a bundled id
  is renamed to `<id>-custom`, with the bundled one switched off so nothing
  changes for you. Agent and debugger files keep their id as overrides, since
  an agent id is tied to your accounts and sessions.
- From now on a file of yours can't take a bundled pack's id. Settings lists
  any file that didn't load under "Needs fixing", with what to do about it,
  and every card says where its pack came from.
- Topic chats come back after a reload, and History lists them. Both looked
  for a Topic's sessions as if its key were a folder, so every Topic chat tab
  was dropped as missing.
- The Gemini and Kimi agents and the Nix language server no longer ship with
  Tori. Nobody could measure them: Google refuses Gemini CLI sessions on
  individual accounts, kimi-cli is unmaintained, and nil needs Nix to build.
- New packs are contributed to gettori/packs rather than to Tori itself.
  See its README.

## 26.1009.0-alpha

- The Monokai Pro theme is gone, since Monokai Pro is a paid theme and was
  never Tori's to ship. If you had it picked, Tori switches to Tori Dark and
  says so.
- Every bundled language server, debugger, formatter, theme and agent now says
  who wrote it, under which licence, and which version of its tool it was
  checked against and when. The files moved to `src-tauri/packs/`.
- An agent file can now just start the agent in a terminal tab, with no chat
  and no session list: `capabilities.sessions = false` at `schema_version =
  6`. Sign-in can also be read from any JSON output with `whoami_kind =
  "json"`. See docs/ADAPTERS.md.
- A session whose agent is no longer installed shows as "Unknown agent" and
  is not resumed in Claude anymore.
- `tori validate-pack` checks a pack file the way a contribution will be
  checked, and `tori packs-index` writes the signed index for the packs
  catalog. Releases now carry the CLI as
  `tori-cli-<version>-macos-universal.tar.gz`.

## 26.1008.0-alpha

- Every hunk can say who wrote it. A toggle on the hunk header in the diff
  tab, a Checkpoints diff or a pull request's file view opens the turn and
  session that wrote those lines, with the prompt, what the agent said before
  the call and the call itself, or a plain reason when nothing Tori recorded
  can say. The editor gutter reads the same answer, and
  `tori checkpoint diff --why` (or `--json`) prints it per hunk.
- From that panel you can ask the session why. The question goes to a fork of
  it in a background tab, so the session itself is never interrupted, and the
  answer shows under the hunk. ACP agents get it when they say they can fork.
- A turn that changed code says whether a test, type check, lint or build ran
  after its last edit: verified, failed or unverified. The mark shows on the
  turn, the session's tab, its History row and Checkpoints. Each project can
  set the commands that count from its menu (Verification commands).
  Settings > Chat > Mark unverified turns turns it off.
- A turn in which the agent read a secret file is marked, and so is a command
  that named one. The key shows on the tab, the History row and Checkpoints.
  `secretWatch.patterns` in settings.json adds to the default list.
  Settings > Chat > Mark secret file reads turns it off.
- An ACP agent's edit to a file it never read, searched or named is marked
  "Edited without reading". Settings > Chat > Mark edits made without reading
  turns it off. Nothing is blocked by any of these marks.
- The composer can reference more than files. `#` lists the project's open
  pull requests, `@` lists the repo's sessions above the files, and
  `@spaces/` and `@projects/` walk the sidebar's tree. The agent gets a
  pointer it can read, not a paste, and the chip opens what it names. Pi chats
  don't offer sessions, spaces or projects.
- The autopilot can pick up a project's issues from other repos, filtered by
  labels, milestone, assignee or extra qualifiers. Settings > Autopilot >
  Projects edits each project's contract, issue sources included.
- Tori can remove worktrees on its own once their pull request merged or
  after they sat idle (Settings > Integrations > Cleanup, both off by
  default). The branch is kept, and a worktree with open tabs, a live session
  or autopilot work is never touched.
- Each added Claude account gets its own `claude-<name>` command in
  `~/.local/bin`, so the other accounts work outside Tori too. Renaming an
  account can move its command along.
- A new or focused session comes in front of a file sharing its pane, which
  used to stay on top. Selecting a worktree with nothing open opens a chat
  draft.
- Astro files get a language server. A server config can now say which
  TypeScript to load, so Vue and MDX servers can be added as config files.
- A branch row measures the branch against the base it was cut from, or its
  pull request's base, instead of always the default branch. Its pull request
  line wraps instead of dropping what doesn't fit.
- Commits, pushes and merges Tori makes itself skip your repo's git hooks, so
  a slow pre-push hook never blocks the app.
- solid-js and KaTeX are updated to clear new security advisories.

## 26.1005.1-alpha

- When Tori closes on its own, it writes a crash file under
  `~/.config/tori/crashes/` (version, thread, message, backtrace) and the next
  launch says so, with Reveal and Report buttons. Uncaught errors in the window
  land in the same folder. Settings > Advanced lists the files and shows the
  version you are running. Nothing is sent anywhere without a click: Report
  opens the bug form in your browser, prefilled.
- The "Update available" pill hears of a newer alpha while you run one. It only
  ever looked at stable releases, and every release so far is an alpha, so it
  never showed. Its click opens that exact release, and when Homebrew installed
  Tori it offers Install, which runs `brew upgrade --cask tori` in a terminal
  tab and offers to relaunch once it finishes.
- The chat queue does more. Option+Enter queues for the next turn even when
  the agent can steer, and Enter still steers. A queued message keeps its
  attachments, and each row has a drag handle, Steer now, Edit and Remove.
  Edit opens it in the composer and sets your draft aside until you save or
  cancel; Option+Up edits the latest one. Cmd+Shift+Enter steers the oldest
  queued message. The queue survives a reload or relaunch and comes back
  parked, so nothing goes out until Send now.
- Cmd+S in the chat composer stashes the draft with its attachments and
  empties the box. In an empty box Cmd+S brings it back, or opens a menu when
  more than one is stashed. Up to 20 are kept, across chats and relaunches.
- A chat can watch a pull request. Turn on "Let a chat watch a pull request"
  under Settings > Hosts, then start a watch from the branch row's pull
  request menu or let the agent call it through Tori's MCP tools. Tori wakes
  the chat once it is idle when a check fails, the checks pass, the branch
  conflicts, or someone else comments or reviews. Each wake is a paid turn, so
  wakes are at most one per five minutes.
- Resume at reset: a Claude chat that stopped on a usage limit continues by
  itself shortly after the limit resets. Off by default, under Settings >
  Chat, or for one chat from the limit banner. The queue and the spend ceiling
  still apply.
- A project can have a worktree setup command, set on the Worktree settings
  page (it was Shared in worktrees). It runs in every worktree Tori creates,
  never on reuse and never on a fork's pull request, and a toast says when it
  finishes or fails, with the log one click away. With "wait" on, the
  autopilot and spawned sessions wait for it before starting.
- Space tiles can sit in a rail down the sidebar's left edge (Settings >
  Appearance > Space tiles: Left). The rail scrolls, has a New space tile and
  stays on screen when the sidebar is hidden. With the bottom strip, hiding
  the sidebar leaves a status chip, so a session waiting on you still shows.
- Find and replace in the editor floats over its top right corner: inline
  toggles, a match count inside the field, search as you type, and replace
  behind a chevron.
- A branch row shows its diff size and uncommitted work on its second line,
  and a pull request needing attention gets its own mark. The Changes tab is
  titled with its branch.
- A changed file's diff opens as a preview tab, pinned on double click. Tabs
  show their git status letter, and a diff tab's icon shows its mode.
- A chat draft opened in the editor is a prompt-N tab with a check to send it
  back.
- Tooltips open after 700ms and close as soon as you leave.
- A session spawned from a chat starts in that chat's mode and model.
- A Topic chat is told its Topic with its first message, again after a
  compaction, and on every change to the Topic, not only a new folder. A
  worktree made outside Tori on the Topic branch is adopted as a member.
- Long chats open faster: Tori loads the tail of the history and pages older
  rows in as you scroll up. Code highlighting runs off the main thread, so a
  streaming reply no longer stutters, mermaid diagrams draw only once on
  screen, and a large markdown preview renders in slices instead of freezing
  the window.
- Tori grew sluggish after hours of "needs you" notifications answered from
  the phone. A notification is now taken down once its session moves on.

## 26.1002.1-alpha

- Releases are published at github.com/gettori/tori/releases, beside the
  source. Builds up to 26.1002 look for updates in the old place and will hear
  of one more, which says where to go.
- Join lines is on Ctrl-J. Its old chord, Shift-Cmd-J, has opened the autopilot
  since 26.927, so in the editor it did nothing.
- Codex and Pi chat through `npx`, and the Agents card said Ready without it.
  It now says "Chat needs npx", the picker leaves the row inert with the same
  words, and the terminal, which needs only the agent's own binary, is
  unchanged.
- A link the autopilot writes to a place in Tori opens it again. The sanitizer
  added in 26.1002 dropped the link's target.
- The app's identifier is now `app.gettori.tori`, after the domain it lives at
  (`app.gettori.tori.mobile` on the phone). macOS and Android treat that as a
  new app, once: what the window remembered (open tabs, zoom, view choices,
  unsent PR review drafts) starts fresh, macOS asks for its permissions again,
  and the phone app installs beside the old one and has to be paired again.
  Everything under `~/.config/tori/` is untouched. Remove the old phone app by
  hand.

## 26.1002.0-alpha

A Topic can hold a repository without branching it. A member starts as a
reference, a read only view of the repo's own checkout, and becomes a worktree
when the work needs one. Topic chats run from a home folder that sees every
member. A security audit lands with it: nothing in a folder runs until you
trust the folder, rendered HTML is sanitized behind a content security policy,
and remote devices connect over Tailscale only.

### Topics

- A Topic can attach a project as a reference, with no worktree. Tori never
  stages, commits, discards or pushes in a reference, and a pull is fast-forward
  only. Its row wears a lock, says how far behind origin it is, and warns when
  the checkout is off its default branch or has local changes.
- A member moves between reference and worktree from its menu. Create worktree
  builds it on the Topic branch, and Remove worktree keeps the branch, so
  creating it again picks the work back up.
- A Topic chat starts in the Topic's home folder with every member added, along
  with each member's permission rules and its CLAUDE.md. Running chats pick up a
  member that is added or moved.
- A Topic chat cannot write in a member's repo outside its own worktrees. It
  asks for a worktree instead, and a setting on the Topic menu decides what
  happens then: ask first, create it, or refuse.
- Checkpoints from a Topic chat cover every worktree member, and a rewind checks
  all of them before it writes anything.
- The New Topic dialog is a picker and a picked list: repos on the left grouped
  by Space, a card on the right for each with a Reference or Worktree toggle.
- A Topic draws as a project row with its members as worktree rows under it.
  Collapsed it is one line with member chips and a status. Click a member to
  open the Topic on it. A new Topic opens expanded, and the list keeps its open
  rows across mode switches and restarts.
- An expanded member row shows its pull request on a second line, and a failing
  check lights the member's chip and the Topic's rollup.
- The Topic row shows its chat status beside the sync pill.
- Files, Changes and Pull requests show members as a strip of tabs. Search
  always covers the whole Topic. The titlebar reads Topics > name.
- A Topic's worktrees no longer show under their repository in Spaces. They
  live in their Topic. Turn on Show Topic worktrees in Spaces, in Settings,
  Integrations, to list them there too.

### Security

- Git runs only in a trusted project, since a repository's own config and hooks
  run with it. A refused folder offers the trust prompt.
- claude starts without a folder's own settings until the folder is trusted, so
  its hooks cannot run on the first message.
- No formatter runs in a project that is not trusted. The editor offers to trust
  it once a session on save, and every time on a manual Format Document.
- Rendered HTML is sanitized with DOMPurify. Chat shows raw HTML as text and
  turns a remote image into a link, and links in the Markdown preview are routed
  rather than followed.
- The app has a content security policy on desktop and on the phone, and the
  asset scope is narrowed from every file to the home directory, external
  volumes and temp.
- Remote devices connect over Tailscale or loopback only. A LAN address is no
  longer offered, and one saved by an older build is refused. Settings says why.
- The autopilot no longer answers a worker's permission prompt. It waits on the
  card or a paired device.
- A terminal program can no longer read the clipboard. It can still set it,
  which is how a copy over ssh works.
- The phone's device credential stays out of Android backups and device
  transfers.
- Crates with open advisories are updated: rustls, plist and wayland-scanner.

### Chat

- A chat can notify when it finishes its turn, and both that and needs you can
  play a sound. Each has its own switch in Settings, Chat, Notifications, with
  a play button to hear it. Only the needs you notification is on to begin
  with, as before.
- Collapse agent work, off by default, folds the thinking, tool calls and hooks
  between two replies into a one line card you can open. It is in Settings and
  on the status strip menu.
- Enter sends a question's answers. Shift+Enter is a new line.
- An agent is ready when any of its accounts is signed in, and a new chat with
  no chosen account starts on a signed in one.
- Chat sessions get the login shell's PATH, so hooks find tools that only your
  shell rc adds.

### Files and changes

- A single click in the Files tree opens a preview that the next click
  replaces. A double click on the row or the tab keeps it, as does the first
  edit.
- Open Markdown and SVG rendered, in Settings, Editing, makes the rendered view
  the default.
- The Checkpoints tab lists every session's turns by prompt. A row opens the
  turn's files with their line counts and diffs, and the revert and rewind
  actions.
- Git state refreshes when HEAD, the index or a ref changes outside Tori.
- A new untracked folder shows as its files in Changes, not as one line.

### Elsewhere

- 17 more themes, and the picker is split into Dark and Light tabs.
- The Settings header has a keyboard shortcuts button, and the shortcut sheet
  fits without scrolling.
- Tab strips have no gap between tabs.

### Fixes

- Long sessions stay smoother: looping animations are isolated, Markdown lexing
  is capped per frame, and off-screen terminals give up their WebGL contexts by
  canvas size.
- The Changes panel follows the member picked in the sidebar.
- The tori MCP server still starts when claude settings set their own PATH.

## 26.927.1-alpha

A branch keeps its story after its pull request is done. The pull request stays
on the row once it merges or closes, a deleted remote branch says so, and a
closed pull request can be reopened. The Changes panel learns to rebase, and
the first run intro is drawn with the app's real screens.

### Branches and pull requests

- A worktree keeps its pull request line after the pull request merges or
  closes, with when it happened, on GitHub and GitLab. A new branch reusing an
  old name, or the base branch itself, does not pick up the old one.
- A branch whose pull request merged with nothing made since rests on a faint
  teal wash. A closed one is dimmed.
- A merged branch has nothing left to push unless work came after the merge,
  and Open PR goes away when there is nothing new to propose.
- A branch whose remote was deleted reads as deleted in the sidebar, the
  Changes pill, the Pull Requests panel and the graph header, instead of as
  having no upstream yet. Once its pull request has merged, the pill is a plain
  label, so a push cannot republish it.
- A pull request closed without merging gets Reopen PR where Open PR was. If its
  remote branch is gone, the branch is pushed back first, but only when its tip
  is the pull request's own head and the head is not a fork. Commits made past
  it get Open PR instead.
- A branch whose upstream was force-pushed over it offers a reset to the
  upstream instead of a push and a pull.

### The Changes panel

- Rebase from the Changes menu: onto a branch, interactive, with autosquash,
  and continue or skip one that stopped.
- The commit box is hidden until you turn on Commit in the Changes menu.
- The bottom tabs under Files and Changes fold into +N when they overflow.

### The intro

- Every slide is a miniature Tori window built from the app's own components,
  the cockpit and the phone app included, in a larger dialog.
- The autopilot and the phone app get a slide each, saying where to turn them
  on, since both are off by default.

### Elsewhere

- The Scripts section shows which scripts are running, and clicking one focuses
  its running tab.
- The titlebar's phone button shows whenever remote access is on. With no phone
  paired, its card links to Settings > Remote.
- A project row shows its actions menu under the pointer, and the menu can
  prune stale worktrees.

### Fixes

- On the phone, the bottom bar no longer clips a space's status bubble.
- A dev build keeps its config in `~/.config/tori-dev`, so it no longer takes
  the installed app's remote port and credential.
- Leaving an intro slide no longer pulls focus onto a rail button.

## 26.927.0-alpha

Three things arrive together. Tori has an app socket and a `tori` CLI, so a
shell, an agent or a script can drive the app it is running inside. The
autopilot takes an issue to a pull request you approve, with its workers on
screen in a new Cockpit. And Tori runs on a phone: this release carries an
Android APK beside the macOS DMG.

### The autopilot

- Enable it in Settings and the titlebar carries a Cockpit switch. The
  autopilot itself starts and stops from the cockpit.
- Tell it to work on an issue and it reads the issue, titles the item, links the
  branch, makes the worktree, spawns a worker on the project's picks, and brings
  you a pull request to approve. Asking it to review a pull request runs the
  same way, to one approved review.
- It posts nothing outward on its own. Opening a pull request, submitting a
  review and merging each need an approval you granted for that exact draft, and
  the card shows what would be posted: the title, the branches and the body, or
  the verdict with its line comments, or the merge method and head.
- Every project has a contract: whether work ships as a pull request, how far
  the autopilot goes before it asks, whether it picks work up unasked, and the
  agent, account and model its workers run on.
- It picks up what is assigned to you. Each forge tick reads your assigned
  issues and review requests, and a project's first tick only proposes, so an
  old backlog never starts itself.
- The queue is on disk, so killing Tori and relaunching gives back the same
  items, and an approval nobody answered comes back pending. An item closes
  itself when its pull request merges.
- Workers are locked while it drives them: nothing to type into, nothing to
  close. Stop the autopilot and they go back to being ordinary sessions that
  notify you themselves.
- It wakes from Rust on a worker's question, permission, end, idle, stall or
  pull request change, so waiting costs no tokens. It compacts at a context
  percent you set, and a resume reconciles rather than replaying the brief.
- Every ref it shows reads as the number and the place it lives, so the number
  opens the issue on the forge and the place opens that worktree with the
  worker's tab.

### The Cockpit

- The cockpit opens on a banner saying where the ship stands, the crew as cards
  ringed in the colour of their state, and the activity as a ship's log.
- The banner plays one of six scenes picked from the local hour, dawn to night,
  and turns to a storm when more workers are out than your limit allows.
- The autopilot's own chat is embedded live. Leaving the view detaches from the
  session instead of closing it.

### The phone

- A Tauri Android app, attached to this release as `Tori_<version>.apk`. Pair
  it by scanning the QR in Settings > Remote, or by typing the code.
- It opens on the project tree, each unit's rollup kept live, drawing the
  desktop's own status marks, sync marks and pull request line. Worktree cards
  carry the changed lines and the commits ahead, and one the autopilot is
  working in turns violet.
- A chat streams live: steer it, answer its questions and permission prompts,
  approve a hold, stop a turn, page back through its history. A New pill spawns
  a chat in that folder on the agent last used there.
- The wheel opens the autopilot's own screen: the scene by the hour, your calls,
  the queue and the crew.
- Light and dark on Tori's own tokens, the sailboat on the pair screen and the
  launcher, and a layout that stays put around the keyboard.

### Remote access

- Settings > Remote serves the socket's protocol over a WebSocket on an address
  you pick. Off by default, and it says whether Tailscale is installed and
  connected.
- A device pairs with a one time code that lives five minutes, works once, and
  burns after five wrong tries. Paired devices are listed with Revoke, and a
  phone icon lights in the titlebar while one is connected. Pairing a phone
  again replaces its old entry rather than adding a second.
- A credential is one variant per front, so the network front never takes the
  process token. A device reads, steers, interrupts, answers and approves a hold
  as you. It cannot spawn.

### The tori CLI

- `tori` runs from any shell Tori opened: `sessions`, `session tail`, `events`,
  `steer`, `spawn`, `open`, `budget`, `worktree new`, `checkpoints` and
  `checkpoint diff`, which can now span a run of turns rather than one.
- `tori ask` puts a question card in the chat that called it, with the needs-you
  dot and a notification, and waits for the answer. If the wait runs out it
  prints an id, and `tori ask --wait <id>` collects the answer later.
- Every PTY tab and chat gets a token of its own, so the socket knows which
  session is calling and fills in its project, folder, agent and account. A
  caller holding only the process token is an outside caller with no defaults.

### Tori's own MCP server

- `tori mcp` serves the socket's method table over MCP stdio, so an agent sees
  Tori's own tools and a tool list is trimmed to what that caller may call.
- Every claude session Tori launches gets it with `mcp__tori__*` pre-allowed and
  nothing else, so Tori's tools run without a permission card. An ACP adapter
  gets it when it opts in, which is on for codex and opencode.
- A session spawned by another is a worker. It may ask, and its question reaches
  its spawner, who can answer on your behalf. Spawning and steering stay
  refused to it.

### Sessions

- A session's dot is composed in Rust now, from PTY activity, the transcript
  tail and its own liveness probe, with the webview reporting only what it alone
  knows. The sidebar, the tray, the dock badge, History and the tab marks all
  read what Rust sends, so a window reload keeps them and fires no second
  notification.
- The sidebar's tree is served as `projects.list`, and every session says which
  unit row it belongs to.
- `session.history` pages a conversation by whole turns, and a turn too big for
  one page pages by event inside it.

### Elsewhere

- Every terminal tab carries a leading glyph for its kind.
- The titlebar's usage is one chip of whole percentages, each account still
  opening its own card on hover.
- Holding Cmd underlines what a Cmd-click would jump to.
- What Tori writes into a chat reads as Tori's rather than as yours, drawn
  larger with the plain Tori mark.
- Clicking a needs-you notification lands on the chat that needs you.
- The Ghostty and VS Code buttons are gone from the topbar.

### Fixes

- A question asked while you were elsewhere is still answerable when the view
  attaches.
- The cockpit's chat no longer remounts on every autopilot turn.
- A session whose transcript sits beside a subagent directory no longer reads as
  empty.
- A project's branches and its worktrees are counted apart.
- The phone reconnects when its socket goes half open, and a page of history
  gets 30 seconds rather than 10.
- A dev build keeps its forge token in a file, so a hot reload stops asking for
  your login password.

## 26.922.0-alpha

Tori speaks to language servers and debuggers for languages it had never heard
of a release ago. Servers install from a pinned catalog, linters run beside
them, Python, Go, Rust, C and C++ get debuggers, and anything that would run
your project's own code asks you to trust the project first.

### Language servers

- 34 more languages install from a pinned catalog: npm at an exact version, or
  a GitHub release checked against its sha256 before anything is written. Your
  own copy on the PATH wins over the one Tori installed. The ones a toolchain
  owns say so instead.
- Open a file whose server Tori can install and a banner offers it, with
  Install, Not now and Never for this language. When the install lands, every
  open file that wanted it gets it without reopening.
- Settings > Languages > LSP is a card per server: a dot, a kind tag, a switch,
  the program, the status and the extensions, under Ready, Installable, Manual
  and Per project tabs with counts and a search. Install, Update and Remove sit
  on the card, and a server that needs `brew`, `go install` or `rustup` runs it
  in a terminal inside the card, so Settings stays open and a prompt can be
  answered there.
- A file can have a primary server and secondaries beside it. Their diagnostics
  arrive together, each remembering which server said it, and the Problems
  panel names the source.
- ESLint ships bundled. Biome, oxlint and Ruff run from the project's own
  install.
- Code actions, Format Document and fix-all ask every server on the file that
  can answer. Fix all on save is a new setting, off by default.
- Go to implementation and type definition, on `Cmd-F12` and `Shift-Cmd-F12`.
- A server that dies says so, keeps its last output and can be restarted. One
  that does not count positions in UTF-16 is refused instead of left to write
  edits in the wrong places.
- The breadcrumb bar says what a server is busy with, and a question from a
  server opens a dialog instead of being refused.
- `rust-analyzer` is reported missing when all that is on the PATH is rustup's
  proxy.
- 143 languages highlight, from CodeMirror's own catalogue.

### Project trust

- Opening a file used to run the repo's code: `typescript-language-server`
  loads the workspace's TypeScript and its tsconfig plugins, `rust-analyzer`
  runs build scripts and proc macros. A server like that now starts only in a
  project you trust. JSON, YAML, highlighting, editing and saving never needed
  it.
- The first refused start shows a toast with Trust, and trusting replays what
  was refused, so nothing has to be reopened.
- Debugging is gated for every debugger, not only the ones that run project
  code, because the program being debugged is the project's own.
- Trust lives in `~/.config/tori/trusted.json` and never inside the project, so
  a repo cannot mark itself trusted, and one answer covers every worktree of
  the project. Settings > Languages > Projects lists trusted and untrusted with
  a search, Revoke and Revoke all. Everything you had already opened counts as
  trusted on the first launch of this build.

### Debugging

- Debug adapters are TOML now, the way agents and language servers already
  were, with stdio, TCP and socket launches and user files in
  `~/.config/tori/dap/`.
- Python through debugpy, which Tori installs into a venv of its own while your
  program runs on the project's Python. F5 offers this file, a module, or
  pytest on this file.
- Go through Delve: this package, or its tests.
- Rust, C and C++ through lldb-dap, which Xcode already ships. F5 on a `.rs`
  file offers the package's binaries and runs `cargo build` first, with the
  build in the console and Rust's own formatters loaded, so a String reads as a
  String.
- The debugger comes from the file in front of you, and a target is remembered
  per debugger, so F5 replays the right one. Stop and restart act on the run
  you are looking at.
- Debugger cards carry install, update, uninstall and a switch like the server
  cards, and F5 offers Install when the debugger is missing.

### Formatters and linters

- Formatters are TOML too, and one that declines a file hands it to the next,
  so a `.rs` file in a repo with a `.prettierrc` still reaches rust-analyzer.
- Black, Ruff, oxfmt, gofmt, shfmt, stylua and Vite+ join Biome and Prettier.
  Python tools come from the project's own `.venv` when it has one.
- Linters and Formatters get their own sections in Settings, with a switch per
  job, so Biome can lint without also formatting.

### The editor

- Tab size and indent with spaces are settings, and a file's `.editorconfig`
  outranks them. Whitespace is tidied on save.
- A closed tab keeps its folds as well as its undo history.
- A save that fails says which file and why, and the buffer stays dirty.
- A file that is not UTF-8, or is over 32 MB, shows a banner instead of a
  buffer, so it cannot be overwritten by an empty one. Over 4 MB it opens
  without folding, guides, the minimap or a language server.
- Every editor pane sits in an error boundary with a Reopen button.
- Diff views read like the editor: its font, its surface, its soft wrap.
- The editor's popups and panels wear Tori's own tokens and stop growing at a
  cap.

### Tabs and the dock

- The tab menu has close others, close to the right, close saved, copy path,
  copy relative path and reveal in Finder, acting on the pane's own strip.
- Middle click closes a tab, and a dirty one still asks first.
- A file dragged from the tree onto a pane opens in that pane.
- The launch menu leads with the shell and gives every row a glyph.
- The dock keeps its new shell button beside its tabs, and its hide button at
  the far right.
- `docs/TERMINAL.md` explains what a shell tab inherits and why an rc file that
  attaches tmux does it inside Tori too.

### Fixes

- The Changes count sits in the corner of the tab's icon and stays there when
  the tab is selected.
- Unpublished commits are counted before the first push.
- A worktree branch with no tracking config is pulled from origin.
- The space strip's pill no longer jumps when it opens.
- What `/usage`, `/context` and `/cost` print is shown, and is still there when
  the session is reopened.
- Codex attaches images where the model says it takes them, and its model list
  is read the way the rest of the catalogue is.
- The first file opened after a reload no longer pushes the panes down while
  the editor loads.

## 26.920.0-alpha

Pull requests are read in Tori now. The sidebar says which branches have one,
the panel says where the one in front of you stands, and the review itself,
the files, the conversations, the checks and the verdict, happens in tabs with
room to read them.

### Pull requests

- The Pull requests panel is about the branch in front of you: one pull
  request, where its checks, its reviews and its merge stand, and its files.
  The project's whole list has a tab of its own, and picking a row there opens
  it, including a pull request on somebody else's branch.
- The review happens in the panel. Review, Conversation, Checks and Merge sit
  in a collapsible section at the bottom, at a height that survives a relaunch,
  and each verdict line above opens the one it belongs to.
- A file opens as a diff tab in the stage, with its conversations between the
  rows they are anchored to and a composer under them. File rows take one
  replaceable slot, so walking a forty file pull request does not leave forty
  tabs behind; a double click or the first edit keeps the one worth keeping.
- All files stacks every file into one scroll, for reading a change in order.
  The first ten open on arrival and the rest when you open them.
- The files are a tree, the shape the review on github.com uses, and every row
  carries a Viewed box. A folder's box marks everything under it, and shows a
  dash where only some of its files have been read.
- Checks group by outcome, worst first, with the count and the colour on the
  heading rather than on the name of somebody's job.
- A draft review survives a relaunch. Each held comment remembers the diff row
  it was written against, and the submit is refused if that line has moved or
  now reads differently, or if the branch has moved since the patches were
  read.
- Approve, request changes or comment from the panel or from the pull request's
  own tab. They are one review, not two half-written ones.
- `j` and `k` walk the panel's files, `n` and `p` walk a diff's conversations,
  and `Cmd+Shift+R` opens the tab the review is sent from. These are the app's
  first bare letters, so they stand down while you are typing.
- Merging is still in one place, the panel's merge control, and still gated on
  the server's own verdict.
- A branch with no pull request says which kind of nothing it is, and the four
  you can act on carry the button that does it: push and open one, push only,
  open one, or cut a branch when you are standing on the base.
- Asking an agent to draft the description names what the branch changed,
  measured against the base rather than against everything the base has gained
  since you forked.

### The sidebar

- A branch with a pull request grows a second line for it: the number, the
  state, the checks, the comments and the age, with the title behind a tooltip.
  The marker that said a branch has none is gone, because the missing line says
  it.
- The row's glyph says where you are standing. The branch tip fills and the
  mark brightens, in place of the teal dot beside it.
- A bare repo with no worktrees dashes the folder half of its glyph instead of
  wearing a `stub` pill.
- The conflict count sits on the red mark, so a branch that is both behind and
  conflicting no longer reads `1 master: 1 conflict`.
- The sync chip is rounded like every other control, and its text sits on the
  glyph's line.

### Branches and worktrees

- The add branch dialog fills from what is on disk and opens at once. The
  network is behind a Reload button, and the fetch on open is the scheduled
  quiet one rather than seconds of ssh with nothing on screen.
- Creating a branch or a worktree says where it starts. The base defaults to
  the repo's default branch and is picked from a filtered list rather than a
  scroll of hundreds.
- A local branch nothing is standing on can be deleted from the picker. It asks
  first, and says whether the branch has commits the remote has never seen.
- The picked row keeps its colour and wears a green check, the trash shows
  where the pointer is rather than where Enter goes, and the filter survives a
  click.

### Changes

- The Changes tab carries the number of changed files whenever another pane is
  in front of it, and drops it when its own panel is open and saying it better.
- A worktree's branch is no longer called unpushed in the Changes header while
  the sidebar row counts it. Both measure against the remote branch of the same
  name.

### Fixes

- A fetch that loses a ref to another git on the same repo is no longer
  reported as a dead remote, and a failed fetch's tooltip is clamped to six
  lines instead of carrying the whole of git's output off the screen.
- A tooltip can hold a path without it running out of the box, and the conflict
  list inside one stops at three and a remainder.
- "Last commit now ago" says "just now".
- A branch named like `2427-message-thread` no longer reorders itself to
  `message-thread-2427` when it is truncated from the front.
- Checks on a worktree checkout are found. The panel was looking the poll's
  status up under the worktree folder rather than the project that holds it,
  and reported that nothing had covered the branch.
- A long base name stays inside its button, and Add worktree no longer breaks
  in two when the path hint claims the row.

## 26.918.0-alpha

A fresh Tori opens a setup window instead of an empty sidebar. It shows a
short intro once, then goes through agents, base folder, space, git hosts and
a first project, and ends on a summary before Tori opens.

### First run

- The intro is six slides on how Tori works, one of them on Topics. Finish or
  skip it and it does not show again. If you already saw the old greeting, you
  skip it.
- Agents lists the agent CLIs found on this machine, with version and sign-in
  state. Install and sign-in run in a terminal inside the window, so a login
  prompt can be answered right there.
- Base folder and space are required. Tori does not open until the base folder
  has at least one space, and picking a folder that already has spaces is
  enough.
- Git hosts signs in to github.com or gitlab.com the same way Settings > Hosts
  does, and turns on git push and fetch for that account.
- First project makes a new folder, clones a repo, or sets up a bare repo with
  a worktree for the default branch. If git is missing it offers to install
  it.
- Ready shows what was set up, and for anything skipped, where to finish it.
- Before a space exists the window cannot be closed. After that, Escape or a
  click outside closes it, like Open Tori. Reset root (forget only) in the
  sidebar's menu shows the intro and setup again.
- The sidebar's welcome message and the greeting in Settings are gone.

### Agents

- Claude, Codex, Gemini and OpenCode have Install, Update and Uninstall in
  Settings > Agents, through npm. npm's global bin has to be on your login
  shell's PATH for Tori to find them.

### Topics

- Features are called Topics now, in the sidebar, the dialogs, the command
  palette and the error messages. They are stored under the new name, so
  Features made before this update do not show up. Their worktrees stay on disk
  and still appear in Spaces.
- A Topic's branch is exactly what you type. The New Topic dialog fills Branch
  from the name until you edit it, with no `feat/` prefix, and holds Done on a
  branch name git would not accept.
- A Topic worktree in Spaces wears a small tag instead of the "in <name>" chip.
  Hover it for the Topic's name, click it to open the Topic. The Topics tile in
  the sidebar uses the same tag.

### Spaces

- Pinning a folder from outside the base folder is gone: no "Pin folder" in the
  sidebar's gear menu, no "Unpin" on a pinned project. Spaces now come only from
  the base folder. A `paths` list or a legacy `[[project]]` table left in the
  config is ignored rather than read.

### Hosts

- Signing in to a GitHub host no longer goes through the browser. Tori uses the
  login the GitHub CLI already has where that fits, and asks for a classic
  token otherwise. GitLab still signs in with a code in the browser.
- A GitHub account signed in through the browser before this keeps working.
  Nothing renews it, so if GitHub stops accepting it, sign in again and paste a
  token.

### Fixes

- Bare + worktree from the sidebar now cleans up and shows a failure when the
  clone fails. Before, it printed Done and exited as if it worked.
- A repository URL starting with `-` is no longer read as a git option when
  cloning.

## 26.914.2-alpha

- A new Claude account can use an empty folder. Adding an account from a folder
  used to require Claude's files already in it, so a fresh folder was refused.
  An empty one (a lone `.DS_Store` counts) now goes through the normal login
  tab. A folder holding other files and none of Claude's is still refused, so
  the sign-in never writes into something else.

## 26.914.1-alpha

A project can limit which agents run in it, a new worktree opens straight onto
a chat draft, and a Claude turn that fails now says why.

### Chat

- Creating a worktree from the sidebar opens a chat draft in it, so it no
  longer lands on an empty tab strip. A reused worktree folder with tabs coming
  back keeps those instead.
- A Claude turn that fails on auth shows the reason. The CLI sends it only in
  the final result and never streams it, so the turn used to end with nothing
  on screen.
- When a Claude process dies, its message keeps the reason from stderr instead
  of sometimes losing it to a race with stdout closing.
- A chat stays working while its subagents and background tasks run, and says
  it is waiting on background work, instead of looking finished.
- Subagent lanes put live ones first, and past two finished ones the rest fold
  behind a `+N done` chip. The lane you are reading stays visible when folded.
- The transcript scrolls with the wheel anywhere in the pane, gutters included,
  not just over the centred column.

### Agents and accounts

- A project row's menu has Agents..., to allow only the agents and accounts you
  name in that project. Worktrees inside the repo share its rule, and anything
  else shows as not allowed in this project.
- Claude's Keychain item is read through `/usr/bin/security`, which the item
  already trusts, so macOS stops asking for access after every rebuild.
- Every account on an agent offers the same usage chips, and a second
  account's titlebar row draws all the windows you chose for it unless the
  topbar is narrow.
- The chat's quota notice only speaks for windows the account shows, so the
  overage window no longer warns alongside the weekly one when its chip is off.

### Fixes

- Keeping a shared file in a worktree that git does not list now moves it back
  properly instead of leaving the link behind.
- The commit target chips have names for screen readers.

## 26.914.0-alpha

Claude accounts no longer assume `~/.claude`. You can add an account from a
config folder you already have, and Tori stops creating an empty login on a
machine that keeps Claude somewhere else.

### Accounts

- Add a Claude account from an existing config folder, like `~/.claude-work`,
  instead of one Tori makes. The folder has to already hold Claude's files,
  and if it is already signed in no login tab opens. The default home and a
  folder that is already added are refused.
- A Browse button next to the folder field opens a folder picker with hidden
  folders shown, so dot folders like `~/.claude-work` are pickable.
- Removing an account made from your own folder only forgets it. Nothing is
  deleted, and it is signed out only if you ask for that in the same dialog.
- Tori no longer writes `~/.claude` at launch. Before, the health check, the
  session watcher and the model probe each created it, so a user who keeps
  Claude in another folder got an empty login they never asked for.
- With no `~/.claude` on disk there is no default account: the accounts card
  says the folder is missing, the first account you add becomes the default,
  and Claude cannot be turned on with zero accounts.

### Dialogs

- The add account dialog matches its mockup, on a fixed field rhythm with
  32px controls so Browse and the buttons line up with the fields.
- Every dialog with buttons gets a hairline above its footer, and the head,
  body and footer are padded on their own. Dialog titles step down to 16px.

## 26.913.0-alpha

The right sidebar is rebuilt on VS Code's model: Files, Search and Changes
work like VS Code's explorer, Search view and Source Control. Diffs and merge
conflicts catch up with it too. A diff can show the whole file with git's hunks
drawn over it and stage from there, and a conflict gets an editable Result
pane. Files shared across worktrees get a page of their own.

### Files and Search

- Files is an explorer: member chips for a Feature in the filter row, a branch
  line with New File, New Folder, Refresh and Collapse, and a row menu with
  Open to the Side, Open Preview, Open in Integrated Terminal, Find in Folder,
  Cut, Copy, Paste, Duplicate, Copy Path, Copy Relative Path and file history.
- Scripts, Outline and TODOs are one collapsible section under the tree, one
  tab at a time. The Tasks, Outline, Docs and Shared tabs are gone.
- Search is VS Code's Search view, with replace and details toggles on the
  search line, Includes and Excludes fields, and a Search Editor tab.
- All three sidebar tabs open the same way: a title or the member chips, then
  their controls, then the content.

### Changes and git

- Changes is rebuilt around committing. The commit box sits near the top as one
  card: one message field (Enter commits, Shift+Enter is a newline), what the
  commit would hold, AI Draft and Commit. Commit is never greyed out; clicking
  it says what is missing.
- Inside a Feature the tab shows one member at a time, picked by chip, and
  everything below follows it: the file list, branch, ahead/behind, Push, Open
  PR, stashes, checkpoints, the graph and the commit box.
- A commit graph: one lane in the sidebar, full lanes in a Graph tab. The
  sidebar colours by branch rather than by push, so a pushed branch no longer
  draws all orange, and its page grows until the base branch is on it.
- Graph, Stashes and Checkpoints share one section under the file list. A
  stash or graph row opens to the files that commit touched, and each file
  opens its own diff tab for that commit.
- A file's diff opens in its own editor tab instead of unfolding inside the
  panel, so several can be open and the file list stays put.
- About forty more git commands are in the palette as `Git:` entries. Pull
  passes `--no-rebase` explicitly, so it doesn't rebase just because
  `pull.rebase` is set globally.

### Diffs

- Diff rows are coloured in the file's own language and numbered on both
  sides, in Changes, commit, session and pull request diffs. Copying lines
  copies only the code.
- A diff tab can show the file itself: a read-only buffer with git's hunks
  drawn over it, removed lines in place, changed characters marked, and a
  second gutter with the old line numbers. It has the editor's selection, find
  and vim.
- From that buffer you can stage, unstage and discard a hunk, or select lines
  and stage just those. It sends the backend the same payload the rows do.
- Next and previous change on Alt+F5 and Shift+Alt+F5, unchanged stretches
  folded into a band, and an ignore whitespace toggle.
- The buffer gets blame in the gutter, an overview ruler with removed and added
  strips, and the editor's breadcrumbs.
- In the plain editor, clicking a change mark in the gutter, or the line number
  beside it, shows the lines that used to be there.

### Merge conflicts

- The conflict tab has a third pane, Result, holding the file as it will be
  written, and you can edit it. An undecided conflict offers yours, theirs,
  both, or by hand.
- When the two sides edit different parts of one line, Both becomes Combine and
  splices the edits together, the same idea as VS Code's smart combination.
- Each side pane has Accept and Ignore above every conflict, and its header
  names the branch and short sha behind that side, for merge, cherry-pick,
  revert and rebase alike.
- The Result pane says what each conflict holds (Holds Yours (HEAD), Written by
  hand), with Remove per side and Reset to base. Anything that would throw away
  typed lines asks first.
- The side panes and Result line up region by region and scroll together.
- A conflicted file opened in the plain editor paints its marker blocks, with a
  mark per conflict on a ruler strip, and each block has Accept Current, Accept
  Incoming, Accept Both and Compare above it.

### Shared in worktrees

- A page opened from a project row's menu, under Add Worktree, shows each
  shared entry and which worktrees actually have its link. Before, an entry
  added after a worktree was made never reached it, and nothing showed that.
- Link a single worktree or every gap at once, stop sharing, or move an entry
  back out.
- Share a file from its own row in the tree. Sharing is a move: the file goes
  into the shared folder and its old path becomes a link, so anything reading
  that path keeps working. A file git tracks is refused.
- The project row carries a mark while a worktree is missing a shared entry.
- A shared folder lists as a folder in the tree and search, not as a file that
  fails to open.
- A hidden checkout, like a wiki on an orphan branch, stays out of the
  worktree list.

### Editor

- Lint and the lightbulb are drawn inline, breakpoints show only while
  debugging, and bookmarks are gone.
- Text fields drop their focus ring; the caret is the cue. Buttons, selects,
  switches and tabs keep theirs.

## 26.911.0-alpha

Tori's commands get a dock, and they stop depending on your shell. The Shells
sidebar mode is gone: a clone, bootstrap or sign-in opens in a dock at the
bottom of whatever workspace is on screen, and an rc that attaches tmux or
execs another shell no longer eats what Tori types.

### The dock

- Clone, bootstrap and sign-in open in a dock under the work card, in front,
  and the branch you were on stays selected. Before, they opened in the Shells
  workspace off screen, so nothing visible happened.
- The dock hides itself when its last tab closes, so a clean clone is dock up,
  progress, dock gone. A failed one stays with `exit N` on its tab, and the
  toast's Show brings it back in front.
- Cmd+Ctrl+J shows or hides it (Cmd+Shift+J is already the editor's join
  lines). The sidebar strip has a dock button at its right end, with a count of
  its tabs while it's hidden, and the gear moved to the left end.
- The + for a plain shell at your home folder is back, in the dock's strip. A
  dock shell is not restored after a restart.
- The Shells sidebar mode, its tile and its list are gone. The dock keeps its
  height and open state across restarts.

### Shells and your rc

- Every tab's shell gets `TERM_PROGRAM=Tori` and `TERM_PROGRAM_VERSION`, so an
  rc can skip its tmux handover when it sees Tori. These replace whatever Tori
  inherited, so a dev run started from Apple Terminal no longer makes every tab
  source `/etc/zshrc_Apple_Terminal`.
- Tori's own commands exec the program directly instead of typing a runner
  script into a login shell. PATH still comes from your login shell, anything
  else your rc exports doesn't. A failed command keeps its output and exit code
  on screen, a program that isn't on PATH shows `exit 127` instead of a tab
  that runs forever, and Ctrl+C shows `exit 1`.
- An agent tab types the agent in only once the shell actually holds the
  terminal. If something else, tmux say, still has it after 5 seconds, nothing
  is typed and the tab shows a banner naming what took the terminal. The shell
  stays running under it.

## 26.909.0-alpha

Settings grew a real page: every account's own files, listed, opened, created
and removed from where the accounts already are. Codex sessions keep their
conversation across a restart. And one selection recipe now runs through the
sidebar, the settings rail and the tab strip.

### Agent files

- Settings > Agents lists what each account's home actually holds: the
  instructions file, skills, commands, subagents, rules and settings. The
  adapter names those files itself, so what a home contains is the agent's own
  answer rather than a list hardcoded in the UI.
- Each row says whether the thing is on disk, not created, or a link, and where
  a broken link points. A folder answers with how many files it holds and lists
  them.
- A row is a summary you open rather than everything at once. The header
  carries the kind glyph, the name, the path relative to the account home and
  what is there; the absolute path moves into the body, where it is not the
  same home repeated six times.
- Rows open in the editor, reveal in Finder, create from blank with an inline
  name, and hand their path to a chat draft. Every action that has to end in a
  tab is off without a selection, and says why.
- A child opens the file it actually is. A command is `commands/<name>.md` and
  a skill is `skills/<name>/SKILL.md`, and the editor used to be handed the
  folder. Children remove too, a skill recursively: a `skills/<name>/` left
  behind with its SKILL.md gone is a half-skill the agent may still load.
- Models and Files read the same way now. The section keeps its own name and
  the accounts sit past it as tabs, one at a time. Models used to lose the word
  "Models" the moment a second account existed, and Files used to stack the
  same six rows per account down the page.

### Codex sessions

- An ACP agent keeps its conversation privately and replays it only to a
  session that is already running, so a Codex tab restored after a restart
  opened blank. Tori mirrors the events to a log of its own as they go past,
  and a restored chat reads its conversation back from there.
- Your own turn is in that stream. Codex answers with no copy of the prompt, so
  anything reading the log later saw the assistant talking to itself. Tori
  writes down the prompt it sent before the request goes out, and drops an
  agent's echo where there is one.
- The sidebar and the chat's status strip get a true prompt count for an ACP
  session, written down by the mirror as it goes rather than parsed back out of
  every turn of every session on screen.

### Quota

- A week scoped to something you cannot pick and run, like the overage week,
  gets a chip of its own instead of riding the model chip. Turning Fable on
  used to put an overage bar in the titlebar nobody asked for.
- Non-model weekly windows stop being read as models. The endpoint spells
  `seven_day_overage_included` exactly like a model week, so it showed up as a
  model called "Overage included", and a Max capture carries two more of them.
- The titlebar keeps reading the account it is showing. Turning the model bar
  off used to strand that account on a rung with no read path at all, and the
  background poll refused to run unless a chat was open.

### Spaces

- A folder says which branch it means. In a plain repo every branch-unit lives
  in the repository folder, so a lookup keyed on the folder alone always
  answered with the first row: coming back to a space lit the wrong branch, a
  session picked by id landed beside itself, and a terminal tab click could
  raise a checkout confirm for a branch nobody named.
- Creating a worktree or a branch lands the selection on it, so the terminal
  and the editor stop pointing at the old folder. Attaching an existing branch
  still does not, since it checks nothing out.

### Chat

- Ctrl+C empties the composer. A prompt abandoned mid-sentence had to be
  selected and deleted, which is the one editing gesture a shell prompt never
  asks for. The file chips stay, each with its own x.
- A session opened from the sidebar gets its permission mode and its effort
  back. Only a restore carried the pick, so clicking a session in the sidebar
  spawned a child with neither, and the Ask pill turned up over a conversation
  that had been set to something else.
- The transcript's banner follows the account's own Warn at rather than the
  global one, so the accounts card and the chat stop disagreeing about where
  the line is.
- The steer control quotes the cost and not how it was measured. The trial
  count and the CLI version are why the number is trusted, not something the
  person waiting on a steer has any use for.

### Look and feel

- One selection recipe everywhere: the brand bar down the full left edge over a
  wash that fades out to the right, square on the bar's side so no corner clips
  it into a lozenge. The settings rail took the sidebar's, and a tab pill takes
  it turned ninety degrees, bar across the top edge and the wash fading down,
  because a strip marks along the edge its pane hangs from.
- Row hovers fade the way their selections do, in the sidebar's project, branch
  and shells rows and in the feature row, which had been lighting up flat in a
  lighter grey than everything around it.
- The settings fields wear one skin: Select's frame, height and hairline on
  every field, no native spinners on the number fields, and a stepper whose
  number is coloured rather than left black by the browser default.
- The input surface sits on the card's own hue instead of a navy nearly twice
  as saturated, so a field stops reading as a blue chip beside an amber switch.
- Every settings pane opens on the same line, and the rail's group headings
  have air above them.

## 26.908.0-alpha

The sidebar stops asking two questions in two places. The mode switch moved
into the space strip, the project tree lost its card frames and its elbows, and
the Features and Shells lists were redrawn against the design.

### The space strip

- Spaces, Features and Shells left the segmented control at the top and became
  tiles in the strip at the foot of the column. Exactly one tile is lit, and the
  lit one grows into a pill that says its name, because a rail of twelve glyphs
  is a legend you have to learn.
- The tile animates between glyph and pill, and its name truncates as the column
  narrows: Hooli, then Hoo..., then the glyph alone. Before, one name too
  wide dropped every name in the row at once.
- Tiles pack left with the actions gear alone on the far right. The "new space"
  + is gone, having been a second route to the first entry of that gear's menu.
- The strip sits at the foot of the column in every mode, and ends on the same
  right edge as everything above it.
- The Shells tile carries its running count only while you are in another mode,
  since in Shells the rows below already name every one of them.
- Gone with the segmented control: arrow-key travel between the three modes. Tab
  order follows the strip, and the palette's toggle still cycles all three.

### The project tree

- No card frames and no elbows. Fourteen projects drew fourteen borders around
  content that needs none; a group's left edge is all that marks it now. The
  rail runs under the rows on the project icon's own centre line, so a hovered
  or selected row starts on the rail instead of clear of it.
- The heading over the projects is the space's name at title weight, with what
  kind of thing it is trailing in the quiet tone, rather than an uppercase
  micro-label that named the column without reading as its title.
- A project's disclosure chevron moved into the leading icon slot and cross
  fades with the project's own icon: at rest the slot says what the project is,
  under the pointer it says what clicking does. The right edge is the status
  rollup's alone.
- Branch rows are padded rather than pinned to 30px, so they size from their own
  label and grow with `--ui-scale`, and a row's fill runs to the row's own edge
  the way the project rows above it already did.
- Branch and worktree glyphs are drawn here instead of imported, so a row whose
  session is mid-turn traces its own path rather than wearing another badge.
  Worktrees trade git-fork for a folder with a branch off it, and the two marks
  are tuned to pulse at one tempo.

### Features and Shells

- A Shells row is two lines: status glyph, name, verdict and an unseen dot, then
  the folder and the command line under it. A failed row says `exit 127` rather
  than only that it failed, and a tab that printed while you were elsewhere
  wears a dot.
- A Feature row is two lines as well, and drops the "N changed" count. The
  ahead/behind arrows and the turn ring the design puts in its place have no
  source yet and are deliberately not drawn.
- Repo chips are monospace in a fixed box. Initials cut from a repo name are a
  code rather than a word, and a proportional face set them at widths that made
  the row read as ragged.
- New Feature moved out of the list and into the head row as a `+`, before the
  filter.
- Selected rows in both lists wear the mark a selected branch row already wore.

### Chat

- A tool card no longer opens itself the moment its call fails or is denied. In
  a turn making a dozen calls that reads as the transcript rearranging itself
  under you; the collapsed row already carries the whole signal, naming the tool
  in the failure colour and reading `Failed` or `Denied`.

## 26.907.1-alpha

- The Dock shows the sailboat on its own again, transparent background and
  all, instead of shrunk onto a light tile. macOS Tahoe puts that tile on
  every plain `.icns`, so Tori now sets its icon on the running app the way
  `pnpm tauri dev` and VLC do. Finder and a Dock entry for the closed app
  still show the tile; only an Icon Composer asset can change those.

## 26.907.0-alpha

Accounts: sign in more than once per agent, and every session says which login
it runs as. Quota lands in the titlebar, Tori's own commands become terminal
tabs under a new Shells mode, and PDFs open as real pages you can quote from.

### Accounts

- An account is part of what a session is, the same way the agent is. A chat or
  agent tab is bound to the account it runs as, and a new tab opens on the
  account this project last used.
- Every account carries its own model catalogue, because a catalogue is an
  account's answer rather than an agent's: two logins of one binary can offer
  different models. The model palette splits the provider row accordingly and
  is wide enough for an account name.
- Rename an account in place by clicking its name. Signing one out asks first,
  and says where that account's profile home is.
- The Models section reads as tabs, one account at a time, and stays live.
- Account cards all start closed, and "Add account" sits in the Accounts
  heading beside "Check again".

### Quota

- Every account gets a quota bar in the titlebar, per account rather than per
  agent, with each agent saying how deep its limits can be read.
- Claude's own rate limit frames now keep everything they carry, including the
  per-model weekly window read off its token once you ask for it. All limits
  share one vocabulary.
- Codex is asked for its quota directly, since it never volunteers it on the
  wire the way Claude does.
- Windows are named as the design names them: `Session, 5h rolling`,
  `Week, all models`, `Week, Fable only`, with a settings chip each.
- The poll reads every account, not just the first one.
- The Usage section and its history ring are gone, replaced by a quota card per
  account.

### Shells and commands

- A third sidebar mode, Shells, beside Spaces and Features, carrying a count of
  what is running.
- Tori's own commands (clone, bootstrap, install, sign-in) run as terminal tabs
  in a workspace of their own rather than as opaque jobs. Each runs from a login
  shell with a runner reporting its exit, so `Ctrl-C` leaves you at a prompt
  instead of killing the tab.
- Open your own shell in Shells, with the row you are looking at marked.
- The Jobs tray, drawer and store are deleted; nothing routed to them any more.

### Composer

- `Enter` inside an open code fence adds a line instead of sending half a block.
  `Cmd+Enter` always sends, even with the completion menu open, and a hint under
  the box says so while you are inside a fence.
- Spell check is on, autocorrect and smart dashes and quotes are off, so a
  misspelt word gets marked but identifiers and paths are never rewritten.
- A long paste becomes a file chip.
- A mention chip checks whether its file is still there, on mount and whenever
  you click back into the box. A missing one goes red and says where the file
  was. It carries a rough token count, and can quote from the transcript.
- A pen button writes the draft to a scratch file and opens it in the editor.
  The composer goes read only while that tab is open and says which tab holds
  the draft; every `Cmd+S` lands back in the box.
- Attachments draw as tiles, and clicking one opens the file it names.

### PDF

- A `.pdf` opens as scrollable pages in its own editor tab, rather than falling
  through to the text editor and being read as UTF-8.
- Zoom out, an editable percentage, zoom in and page controls in the editor bar.
- Select a PDF's text and quote it to the agent by page, over a pdf.js text
  layer laid on each page.

### Interface

- A new mark: the sailboat replaces the S-curve tile everywhere it showed, the
  app icon, the Dock, the README and the dev favicon. The master is
  `app-icon.png` at the repo root; `pnpm tauri icon` regenerates the bundle set
  from it.
- The menu-bar item is a template glyph now, the boat's silhouette in
  `src-tauri/icons/tray.png`, so macOS paints it black or white with the bar and
  dims it when the bar is inactive, the way its neighbours behave. It used to be
  the coloured app icon.
- The bundle carries only what a macOS build uses: the Windows `.ico` and Square
  logos are gone, and so are the Vite and Tauri scaffold SVGs. The dev page is
  titled Tori rather than the scaffold's default.
- Settings draws its own scrollbars in both places it scrolls.
- The Ghostty and VS Code hand-offs moved to the right of the bar, and the dev
  tag is gone.
- A working chat tab breathes in its agent's colour again. Since 26.904.0 it
  pulsed in grey: the tint had moved into a cascade layer, and the tab's own
  unlayered rest tone outranked it.
- Right-click any file tree row to reveal it in Finder, selection and all.
- The background task ticker runs with no lane beside it.

### Known limitations

- macOS only; unsigned, so a manual install still needs the steps in
  [docs/INSTALL.md](docs/INSTALL.md).
- Update checking is a notice only; Tori never installs an update for you.

## 26.904.0-alpha

Subagents get lanes: a chip per helper you can switch into and read while it
works, and again after the session is reopened. Attachments become real chips
that survive a reload.

### Subagents

- Every transcript row now carries the lane that produced it, so a subagent's
  rows no longer arrive indistinguishable from the main agent's on one wire.
- A chip strip above the composer: main first, then one per subagent still
  working, switchable by click or `Opt+N`. Each carries a status dot and one
  figure, elapsed while it runs and its token total once it is done. Selecting
  a lane narrows the transcript to that agent's rows.
- A lane shows what its subagent actually did, with the tool name and its
  arguments. Subagents never stream, so their calls used to reach the panel as
  a bare result with no name on it.
- Reopening a session reads its subagents back off disk, rather than losing
  every lane it had shown.
- A subagent asking for permission inside a lane nobody is watching now shows
  that prompt in main too, with a button into the lane it came from. A lane
  says when it is stuck or has gone wrong.
- The main chip takes the working agent's own hue, orange for Claude, instead
  of sitting grey through every turn.
- The Agents card says which adapters publish `subagents: observable` and what
  that buys you.

### Attachments

- A pasted or dropped file is written under `~/.config/tori/attachments` and
  handed to the agent as a path, the same shape a tree drag or an `@` mention
  already had. Each becomes `[image 3]`, `[pdf 1]` or `[file 2]`, numbered per
  composer and never reused.
- A chip is two controls: its body puts the token in the message by click or
  drag, and the remove button takes the attachment and its token away. An
  accepted `@` mention leaves its token where it was typed.
- An image chip is a 40px preview with its token captioned under it. The remove
  button sits in the top right and stays invisible until the tile is hovered or
  something inside it takes focus.
- A reopened chat gets its attachments back on both replays, the transcript
  Claude writes and the live channel an ACP agent replays over.
- Pasted images draw instead of showing a broken glyph. Tauri's fs scope
  defaults to `require_literal_leading_dot`, so the configured `**` could not
  match a path component starting with a dot.

### Chat

- Sending a prompt keeps you looking at it.
- The composer rests at three rows rather than four.
- Mode and model pills show what the chat was actually spawned on, not the
  adapter's default. On codex and opencode a switch is confirmed from the
  agent's own answer instead of staying frozen at whatever the handshake said.
- A permission-mode pick settles at the turn boundary, and a refusal surfaces
  rather than going quiet.
- The status strip comes down to the height of the breadcrumb bar beside it.
- Follow live edits moved onto the composer's bar, the history button sits past
  the launch control, and the launch button's hover border closes.

### Terminal and jobs

- A pane goes back to whatever is showing in it, one home pane per kind.
- `pty://exit` carries an exit code, so a clean run can be told from a failure.
- A clone, a bootstrap, an install or a sign-in is no longer a tab in the tab
  model.
- A job can be stopped, and says when it ends.

### Elsewhere

- Mermaid fences render as diagrams instead of nine lines of arrow syntax, and
  the preview gets its text back.
- Blame moved to the bar that names the file, so it acts per file rather than
  once for every pane sharing the strip.
- The topbar crumb ends at the branch it names.
- A session whose history could not be read says so with the error on it,
  instead of looking identical to a session with no turns.

### Known limitations

- macOS only; unsigned, so a manual install still needs the steps in
  [docs/INSTALL.md](docs/INSTALL.md).
- Update checking is a notice only; Tori never installs an update for you.

## 26.830.0-alpha

Features: one branch across several repositories, worked on as a single
workspace. Plus a chat that remembers where it left off, and a sidebar that
fits.

### Features

- **Features**, a new sidebar mode beside Spaces. A Feature is one branch name
  (`feat/<slug>`) across any set of repositories. Creating one probes each repo
  for an existing branch, offers to adopt it, and builds a worktree per member
  under `.tori/worktrees`; members that fail are listed with a Retry.
- A Feature opens as one workspace. Editor tabs, terminals, panes and search
  history live under it, while git, the file watcher and the shell follow
  whichever member you are in.
- File explorer, search, Changes, Problems, TODOs and bookmarks draw one
  section per member. Quick open, breadcrumbs, tabs and row menus name the
  repository a file is actually in, so the same `src/index.ts` in two members
  can be told apart.
- Search narrows to the members you picked, and a whole Feature's results open
  as one editable buffer.
- Changes acts per repository: the commit box, the checkpoint strip and the
  git palette commands each target one named member rather than whichever was
  in front. The Feature's sidebar row sums what all of its members have
  changed.
- Rename, reorder, add, repair and remove members from the row menu. Removing
  a repository or deleting a Feature offers what to do with the worktrees
  rather than dropping them.
- A Feature worktree still appears in Spaces, wearing an "in <Feature>" chip
  that opens the Feature with that folder active.

### Chat

- The context meter reads one API response instead of a turn's bill, opens at
  0/1M instead of at nothing, and shows one number over one denominator.
- A compaction says it is running and re-reads its figures afterwards, instead
  of 33 silent seconds.
- A chat comes back on the model, mode and level it was running, and its `/`
  menu completes from whichever agent it is on.
- The composer holds still and the transcript stays pinned to the bottom. A
  long tool call truncates instead of widening the chat.
- A published plan gets its own column and a fold.
- One "Applies to the next turn" note above the input, not one per picker.

### Sessions and sidebar

- Notifications fire when the agent asks a question, not only when it wants a
  permission. One place now answers whether a session is waiting on you.
- Spaces and Features each come back to what they were last on, including the
  worktree a space was left on.
- The current space is named above the tree, the tree is tighter, and the mode
  switch shares a row with the filter.
- The empty area of a space has a right-click menu. A picker commits the row
  you pressed, or nothing.
- A working tab wears its provider's own brand colour.

### Window

- Tori asks before quitting, and the red traffic light closes the window.
- The window drags from the titlebar and the sidebar again.
- Breadcrumbs show the whole branch name.
- A `tauri dev` window is told apart from the installed app.

### Install

- The Homebrew cask clears the quarantine flag itself, so
  `brew install --cask gettori/tap/tori` now takes no flags. Homebrew 6 removed
  `--no-quarantine`.

### Known limitations

- macOS only; unsigned, so a manual install still needs the steps in
  [docs/INSTALL.md](docs/INSTALL.md).
- Update checking is a notice only; Tori never installs an update for you.

## 26.824.0-alpha

First public release. macOS only, unsigned (see
[docs/INSTALL.md](docs/INSTALL.md) for the Gatekeeper steps).

### Agents

- Data-driven agent adapters: Claude ships bundled, and any agent CLI can be
  added by dropping a `schema_version = 1` TOML into `~/.config/tori/agents/`.
  See `ADAPTERS.md`. (This release also bundled `pi` and `opencode`; both were
  removed in a later one.)
- An **Agents** section in Settings showing, per adapter, whether its CLI is
  installed, which version, where sessions are read from, and what Tori can do
  with it. Binaries resolve against the login-shell PATH, so an agent installed
  via nvm, volta, asdf, or mise is found rather than reported missing.
- First run opens on those cards with a short welcome, once.

### Sessions

- Session tree grouped into spaces, with a git-branch graph, worktree support,
  and focus-or-resume terminal tabs.
- Live status per session: working / needs-you / done, with a bubbling rollup
  to the parent rows. Claude additionally drives status from its own hooks.
- Turn-level checkpoints: snapshot per prompt, per-turn diffs, and revert.
- Transcript viewer, touched-file lists, and a context-window meter for
  adapters that declare one.

### Editor and review

- CodeMirror editor with LSP (TypeScript/JavaScript), diff gutters, and
  markdown/image preview.
- Changes panel with stage, unstage, commit, push, and Open PR.
- Hunk comments and editor-selection mentions sent safely into a session.
- Project-wide search.

### Interface

- Command palette (`Cmd+K`), quick open (`Cmd+P`), a shortcut sheet (`Cmd+/`),
  and remappable hotkeys.
- Menu-bar tray, OS notifications, and a dock badge for sessions needing you.
- Dark and light themes, both fully supported, with VS Code theme file import.

### Known limitations

- macOS only; unsigned, so first launch needs the steps in
  [docs/INSTALL.md](docs/INSTALL.md).
- Update checking is a notice only; Tori never installs an update for you.
