# <img src="src/podweft.svg" alt="" width="36" height="36" align="absmiddle"> Podweft

**English** · [简体中文](README.zh-CN.md)

**Podweft helps you track small tasks and coordinate complex work in Orca.**

For an API fix, one Orca item ties the request to the working chat, the change and the checks that verified it. For a new feature, the lead Bot breaks down the work, assigns frontend and backend tasks in parallel, and reviews the replies and test results before accepting delivery. If work stops, the lead can pick up at the first unfinished step.

**Build a team around your own workflow.** For a weekly report, an analyst can summarize the data, an editor can write the draft, and you can approve it. Define roles, link Bots, assign Skills and use workflow labels to route weekly reports and research briefs through different steps.

**Preview** · **Windows · macOS (experimental)** · Orca ≥ 1.4.291 · Vue 3 + TypeScript · [MIT license](LICENSE)

[Example](#follow-a-request) · [Install](#install-podweft) · [First task](#run-your-first-task) · [Task board](#task-board) · [Teams and workflows](#teams-and-workflows) · [Recovery](#recover-a-handoff) · [Development](#development)

![The engineering lead coordinates four specialist chats. Five replies have arrived and QA is retesting the backend fix.](docs/images/dispatch-en.png)

[Open the full-size image](docs/images/dispatch-en.png). The left side illustrates a conversation in Orca. The right side shows the Podweft panel. All examples use fictional projects, accounts, chats and results.

Send a request to the **Engineering lead** in Orca. Open Podweft in the native right sidebar to see who picked it up, what each specialist delivered, and who needs to act next.

- **Keep requests separate.** The lead’s Home chat handles intake and summaries. Each independent request has its own coordinating chat, Orca item and run. Specialists reply directly to that chat.
- **Check the result.** The lead reviews the evidence, routes a failed check back for a fix and asks QA to repeat it. Explicit human approvals stay in Orca’s native items.
- **Use your existing team.** Link Bots to roles, define workflows and choose which decisions to delegate. The scheduler coordinates workspaces, accounts and environments across concurrent requests.

> [!IMPORTANT]
> **Before your first task**
>
> Start with a non-production project. Real-world validation is ongoing. The Worker runs with your local account’s permissions. Review [what it can change](SECURITY.md) before enabling it. Bot scheduling requires Node.js ≥ 22.16. Browsing the panel uses Orca’s runtime.

<details>
<summary><strong>Known limitations and version support</strong></summary>

| Area | What to expect |
| --- | --- |
| Host | Verified on Orca 1.4.324. The minimum declared version is 1.4.291. Changes to the CLI or local SQLite layout can affect synchronization and usage reporting. Check the installation wizard after an upgrade. |
| Teams | Each team can publish a default workflow and scenario overrides. Teams share the local ledger, account pools and environments. Skill drafts belong to one team. Applying a private copy requires a dedicated Bot. |
| Recovery | When delivery is uncertain, check the original chat before resending. Deleted chats may be unavailable. A closed item alone does not prove acceptance. |
| Metrics | Phase totals exclude tokens from chats shared across phases. Check **All phases** for the full recorded total. A reply to a direct assignment is not an acceptance decision. |
| Updates | Updating Podweft leaves installed Skills in place. Review changes in **Skills** before syncing. Existing chats may need to reload their instructions. |
| Releases | The 0.3.x line focuses on fixes and compatibility. This README follows the development branch. Features under **Unreleased** may be missing from the latest tag. |

</details>

[Compatibility](#compatibility-and-permissions) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## Follow a request

> Build an order rules engine. Let me preview a rule before publishing it and roll back if it goes wrong.

### Frontend and backend work in parallel

The architect defines which rule wins when several match an order. The frontend engineer then builds the rule editor and preview while the backend engineer implements matching, publishing and rollback. In **Runs → Parallel runs**, select **Full span** to compare start and end times on one axis.

![Six assignments on a common timeline. The first frontend and backend rounds overlap. A second backend round precedes the QA retest.](docs/images/parallel-en.png)

### The preview and the live request disagree

QA tries the same order twice. The preview uses v2, but the live request still uses v1. The lead records **FAIL** and returns the issue to the original backend chat. The engineer adds the rule version to the cache key. The lead asks QA to repeat the check with the original order.

The opening image captures this moment with **four specialist chats, six assignments and five replies**. Backend and QA each received a second assignment. The blue line marks the pending retest. A green line means the specialist replied. The lead records the acceptance decision separately.

### Verify the fix in Deliveries

QA checks consecutive releases, rollback and the fallback rule. Preview and live execution now both use v2, then v1 after rollback. The lead records **PASS**. **Runs → Deliveries** keeps all six replies and both decisions in reverse chronological order, including the initial failure.

![The lead records a failure at 14:43. Backend reports the fix at 15:16, QA replies at 15:34 and the lead accepts at 15:35.](docs/images/deliveries-en.png)

<details open>
<summary>Explore the full run and replay controls</summary>

![The handoff graph, playback controls and recent activity during the retest](docs/images/runs-en.png)

| View | What to look for |
| --- | --- |
| Handoffs | Drag the playback control to revisit assignments and replies. Select a role to see each round and open its original chat if available. |
| Parallel runs | **Segments** compresses idle gaps. **Full span** keeps them. Select a round to inspect the work. |
| Deliveries | Review tasks, notes, rounds and decisions. Moving the playback control leaves this history intact. |
| Decisions | See user responses, lead decisions, authority changes and decisions made by Bots. |

</details>

## Install Podweft

- **Windows and experimental macOS support.** Windows uses PowerShell. On macOS use zsh, Git, `ps` and `lsof`. A full task with Orca on a Mac still needs verification.
- **Orca desktop 1.4.291 or later.** The host needs built-in Node SQLite and the local Orca CLI. Tested with Orca 1.4.324 on Windows.
- **Node.js 22.16 or later in each Bot’s execution environment** for scheduler commands. The sidebar uses Orca’s bundled runtime. Python is unnecessary.
- **Prebuilt files included.** The repository ships the Worker, panel and scheduler. Review [local permissions](#compatibility-and-permissions) and the bundled Skills before installing.

**Trying macOS?** The v0.3.1 tag includes experimental macOS support. Full Mac desktop verification is still pending. Use a local checkout or unpacked runtime folder if you want to inspect the latest changes. From that folder run the following in zsh with the current Orca app open. Adjust the path for a per-user installation.

```zsh
export ORCA_CLI_COMMAND="/Applications/Orca.app/Contents/Resources/bin/orca"
"$ORCA_CLI_COMMAND" plugin inspect . --json
"$ORCA_CLI_COMMAND" plugin install . --json
```

If dependencies are installed, first export the runtime with `npm run plugin:dir` and switch to the printed folder. The plugin respects the selected instance. When two installations exist, set the CLI path explicitly in the Bot environment. The default profile is under `~/Library/Application Support/Orca` (also checks `orca`). For custom profiles, use the instance's `ORCA_USER_DATA_PATH`. The setup check also looks in `/opt/homebrew/bin` and `/usr/local/bin`. Check `node -v` and `git --version` in the Bot's shell.

With dependencies installed in the source checkout, run `npm run test:cli -- --databases` for a read-only host check. Then try the first task below with a test team. See [macOS scheduler commands](skills/rd-orchestrator/references/macos.md). Process start times have one-second resolution. If file access or process checks are inconclusive, Podweft keeps the worktree.

Choose one installation method and enable only one copy. For a private repository, Git on the Orca host must already have read access.

```powershell
orca plugin install CY-9497/podweft --json
```

Orca selects the latest `vX.Y.Z` tag when available and falls back to the default branch if no version tags exist. In either case, Orca pins the installation to a specific commit.

To install a local checkout, run the following command from the repository root.

```powershell
orca plugin install . --json
```

<details>
<summary>Load a trusted checkout for development</summary>

Use a clean checkout. After installing dependencies, run `npm run plugin:dir` in the Git checkout and use the printed directory for the commands below. This [runtime export](CONTRIBUTING.md#inspect-a-clean-export) stays under Orca’s 2,000-entry limit.

```powershell
orca plugin inspect . --json
orca plugin dev load . --json
```

Orca watches the loaded folder. For a runtime export, switch to the printed folder first. Further edits in the original checkout require a fresh export. Keep the loaded folder in a trusted location.

</details>

If the CLI returns `approval_required`, review the requested permissions and fingerprint before following the approval instructions. Click **Podweft** in the bottom-right corner or run **Podweft · 打开任务看板** from the command palette. Closing the sidebar leaves the chat in place. Click **EN** at the top to switch to English.

## Run your first task

On an empty board, click **Set up and send a first task**, or open **Set up team** from the team menu. You need **one lead and one specialist**. You can skip the project and business accounts for this read-only exercise.

1. **Check the installation.** The wizard checks the local Orca CLI, Node.js, the task ledger and scheduler scripts. You can browse templates and Skills before sending anything.
   On a new device, click **+** next to **Bots** in Orca to create a Codex Bot, then refresh the Bot list. Save its lead binding before requesting other Bots. Saving alone never creates a Bot. Orca manages `bot-items.sqlite`. If absent, recheck after your first native item. The bundled guide, engine and references install together in step 4 below. To install them before creating a Bot, open **Skills → Scheduler version → View details → Install scheduler bundle**. You still need to link the Skills to Bots.

2. **Link the Bots.** Choose an active Codex Bot with a unique name as the team lead and link a specialist such as an architect. Edit role names without changing their scheduling functions or renaming Orca Bots. Selections marked **Unsaved** are still drafts. The operations role requires a real project and is unavailable for this exercise.
3. **Select Create team template.** This creates a separate team, five workflow templates and a local ledger if needed. To request missing Bots, accept their creation cards in Orca, then return and select **Recheck**, link the new Bots and save.
4. **Install and link missing Skills**, then **Publish role bindings**. Check which team will handle new requests. Existing scripts are preserved. If versions differ, compare local edits with the bundled guide and scripts in **Skills** before upgrading.
5. **Send the first task.** Choose a specialist, confirm and click **Send first task**. The lead asks the specialist to total the tickets received over two days. Check the wizard or board for the registered item, assignment and linked reply. The expected answer is **17 + 25 = 42**.

Bot creation requests and the first task can start real chats and consume model credits. The wizard sends this exercise once per team. If delivery is uncertain, [check the original chat](#recover-a-handoff) before taking further action.

For real development, add an environment under **Resources → Environments**, then configure the repository, personal branch and integration branch under **Projects**. Add a pool and accounts if testing requires a login.

## Task board

Choose a week or two-week window. Filter by team, project, status or keyword. The example shows seven requests. Three are active, one needs a decision and three are closed. Select **Order rules engine** to open the handoff graph shown above.

![The weekly task board shows seven requests with team, project, status and authority controls.](docs/images/board-en.png)

The timeline shows 12 requests per page. Dots mark short tasks. Bars include waiting time from intake to completion. **Requests** shows 15 per page and includes cancelled items. In **Runs**, use **Switch request** to jump to another task.

## Recover a handoff

**QA recorded a result but the lead has no notification. Should you run the tests again?** Open **Runs → Handoffs → Handoff recovery**. In this example, three checks passed. The outstanding question is whether the message reached the lead.

![Handoff recovery preserves three passed checks and offers to check the inbox or open the recipient chat.](docs/images/recovery-en.png)

| What you see | What to do |
| --- | --- |
| Delivery unconfirmed | Select **Check original inbox**. If there is no unique match, use **Open recipient chat**. Avoid duplicate assignments, restarts and messages. |
| Notification recorded but confirmed unsent | Resume just that notification from the original sender chat. |
| Delivered and awaiting review | Open the original lead chat to check the reply and execution status. |
| Workspace occupied or work interrupted | Check the owning request, previous chat, files and running services before taking over. Manually closing an item does not establish acceptance. |

After restarting Orca or Codex, ask the lead in Home to “resume the unfinished requests.” The lead checks each request and its prior effects. A recovery notice starts that check. Look for a reply from the original coordinating chat to confirm progress.

The lead keeps the same Home chat when context runs low. The scheduler can rebuild a short index of open requests and pending replies on demand. A context warning alone never opens a new Home, resends work or approves another phase. In **Efficiency**, select a phase to compare its assignments, calls and active time with the previous phase. Suggested checks use available tool records and can include expected test failures.

## Teams and workflows

### Organization and roles

The default team has eight roles. An engineering lead coordinates a requirements analyst, architect, frontend engineer, backend engineer, QA engineer, operations engineer and technical writer. A code reviewer is optional. Groups organize the chart. Specialists communicate directly with the lead for their request.

![The organization chart shows three groups, eight linked roles and the frontend engineer’s Skills.](docs/images/organization-en.png)

<details open>
<summary>Edit groups, reuse existing Bots and sync responsibilities</summary>

In a wide panel, drag roles or groups to move them. Use Ctrl and the mouse wheel to zoom. Narrow panels open in list view. Before deleting a group, choose where its roles should move. Child groups move up one level. Resetting the groups moves custom roles to **Unassigned**.

Under **Roles**, you can add, duplicate, disable and remove roles. Duplicates start without a Bot binding. Update any workflow that references a role before removing it. Engineering teams map each custom role to a supported scheduler role. General teams name their own contributors and republish bindings and workflows after renaming them. Each scheduler role accepts one active Bot. Independent acceptance testing uses the QA role.

In this example, the QA engineer’s **Collaboration** tab specifies which rule versions to compare, what to retest and who should help.

![The QA role lists delivery criteria and collaborators for the order rules engine.](docs/images/roles-en.png)

| Action | Effect |
| --- | --- |
| Use role template | Loads responsibilities, delivery criteria and collaborators in the current language. Keeps Bot bindings and Skill selections. |
| Import from Bot | Loads the Bot’s instructions into the editor. Choose **Save changes** to keep them in the team template. |
| Compare → Apply to Bot | After confirmation, replaces the introduction in the local `SOUL.md` between the title and the first section. Later sections stay intact. Use a dedicated Bot before applying role changes. |

Changing languages preserves saved responsibilities, Bot names and Skill instructions. Orca creation cards show a short summary. To use the full role template, load it, compare it with the Bot and confirm the update. Existing chats may need to reload.

</details>

### Customize a workflow

Choose **Full development**, **Batch changes**, **Black-box testing**, **Prototype** or **API fix**. Use **＋** to start from scratch or **Duplicate** to adapt a template. For each step, choose a role, deliverables, any required human approval and what happens if the step fails.

![The full development workflow includes human approval, parallel frontend and backend work, integration, independent QA and delivery.](docs/images/workflow-en.png)

**Saving updates the draft.** Select a template, request type and execution mode. Confirm and check **Published rules**. A team can publish a default and several overrides. Republish after editing. Existing requests keep their snapshots. Check that the local scheduler is up to date in Skills.

| Mode | Behavior |
| --- | --- |
| Smart scheduling | Use the existing procedures. Set an explicit override to keep small changes out of a default template. |
| Guided workflow | Extra assignments are allowed. Omitting an ordinary task requires a reason. Early receipts never complete later steps. |
| Strict workflow | Assign primary work in stage order. Each omitted ordinary task requires explicit human approval in the original Orca item. Repairs, integration checks and mandatory verification retain their existing safeguards. |

For example, make routine deliveries guided, large or high-risk requests strict and small changes smart. Intake checks large or high-risk work first, then prototypes, API fixes and small changes. A missing override falls back to the default. Standalone verification needs its own rule. Regular reports, research and maintenance keep their existing procedures.

Both template modes check execution tasks before freezing a candidate and check completion before accepting and closing the request. Human approvals, independent QA and code review cannot be waived.

The scheduler checks whether each step is complete and verifies approvals and acceptance results. Parallel steps must all finish before the next stage. On failure, the policy can direct work back to the original role, ask the lead to decide, or pause after a confirmed failure. The lead dispatches the work. Saving or activating a template sends no messages.

### Multiple teams and requests

| Action | What changes |
| --- | --- |
| Switch teams in the header | Board, Runs, delivery records and Efficiency follow the team. Switching back in the same panel restores filters and the recent request. All teams includes unassigned history. |
| Publish role bindings | New requests use the published roles and Bots. The first publication sets the default team. Older items without a team appear under **Unassigned**. |
| Start a regular chat with the lead | That chat can coordinate the first independent request directly, without creating another lead chat. |
| Add related work | The lead can append acceptance criteria to an existing item and group changes that share a project, environment and delivery schedule. |
| Develop independent features concurrently | Each request tracks its own replies. Specialists on the same request use the same workspace. Work defaults to the primary Git worktree. Conflicting edits queue unless large requests require concurrent coding and independent verification. |

Teams can use separate lead Bots or share one. A dedicated lead routes directly to its team. For a shared lead, specify the team or use the matching default. If the default belongs to another lead, name the team explicitly. Lead Bots cannot fill execution roles on any team. Disabling a role retains its binding. To swap Bots, unlink one role first. Ordinary roles require explicit permission to share a Bot. QA and code review require dedicated Bots.

Teams share the local ledger, accounts, workspaces and environment reservations. Podweft identifies a native item by its lead Bot and original number. Active requests keep their original bindings. Older configurations without published bindings continue to match Bots by name.

### Run a non-project workflow

1. Choose **New general team** in the team menu. Bind the lead and contributor to separate Bots. Team tags are for organization. Existing engineering teams keep their development procedures.
2. Create a team Skill such as `weekly-editor`, describe its purpose and tag it with “writing” and “weekly”. Assign it in the team matrix, apply it to the contributor and publish the role bindings. Skill tags filter the catalog.
3. Edit the workflow. Choose the contributor, optionally require a specific Skill, and place each human approval in its own stage. Save, then publish a default workflow or an exact tag rule. Each tag selects one workflow within the team.
4. The lead can inspect `businessTeams` with `coord.cjs mine`. Use `nonProject: true` at intake and `workflowTag: "weekly"` when explicitly requested. Untagged work uses the team default. An unknown tag or a missing required mount stops the assignment. The lead verifies the reply to the original message and records human approval before closing the item. These workflows do not run Git, QA or deployment steps.

**Revisions.** In the editor, select **Review only** on a step that should never receive upstream edits. Publish the workflow again for new items. Older snapshots keep their original steps and offer eligible earlier roles, including unmarked reviewers. Choose the actual author. Once the review report is delivered, use `review` with `completed: true` and `result: "FAIL"` for a rejection. Check `workflow.revisableRoles`, assign revisions and request a fresh review or user approval. See [commands](skills/rd-orchestrator/references/actions.md).

Each team has its own first handoff. Workspaces organize local records. The same OS user can still view all teams. The machine coordinates project, account, environment and concurrency reservations.

### Decision authority

Under **Roles → Authority**, choose a level and categories. Save the role, then select **Publish team authority**. The policy applies to new requests. To adjust the lead’s authority for work already in progress, use the request’s **Authority** button on the board or open **Runs → Decisions**.

| Level | What the Bot can decide |
| --- | --- |
| L0 · Human decisions | The default. Continue approved work and escalate new choices. |
| L1 · Limited autonomy | Make low-risk, reversible choices in the selected categories. |
| L2 · Full autonomy | Make larger reversible choices within the delegated scope. Only the lead can receive authority to approve default design steps or try one additional approach after three failed rounds. |

<details open>
<summary>See the L1 configuration and limits on delegation</summary>

![The lead’s limited authority includes technical choices, test strategy and local service updates.](docs/images/authority-en.png)

A request override cannot give specialists additional authority. Lowering the level also constrains specialists. A change does not wake a chat, cancel a manual pause or approve a pending request. Restoring defaults returns the request to the policy captured at intake.

Human approvals explicitly required by the user, revisions requested by a reviewer, changes to core requirements, weaker acceptance criteria and irreversible actions remain outside delegated authority. **Each Jenkins or Kubernetes update requires explicit user confirmation.** Team policy does not grant host or external system permissions.

</details>

### Optional code review and Git delivery

Developers commit changes in functional batches. An independent reviewer inspects the exact commits submitted for review. The default policy is **By risk**. Projects can also disable review or require it for every code change. Work without a code diff skips review. The active workflow determines whether review and QA can run in parallel.

<details>
<summary>Add a reviewer, resolve findings and authorize a single push</summary>

1. Under **Roles**, choose **Add reviewer** and link a separate Bot. To request a new Bot, use the role details and confirm its creation card in Orca. Link `context-manager` and `code-review`, then publish the bindings.
2. Under **Resources → Projects**, choose the review policy. Risk-based review considers larger features, cross-role changes, shared logic, contracts and data changes. Older teams can keep the default policy without a reviewer. **Always** requires a reviewer binding.
3. Fix P0 and P1 findings. The lead decides P2 findings. P3 findings are suggestions. A re-review covers the changes and original issues. Escalate an issue that remains after two repair rounds.
4. Once review and acceptance pass, select **Check push plan** in **Runs**. Check the repository, personal branch, baseline and commit list. Select **Authorize this push**. Only the original reviewer chat may run `node $rd publish <item-number>`, where `$rd` points to the installed `rd-orchestrator/scripts/rd.cjs`. You can revoke authorization before execution.

The personal branch must be registered, have an existing remote baseline and allow a fast-forward. Local HEAD must match the accepted revision and include only this request’s commits since that baseline. Authorization alone never pushes, force-updates, merges into a shared branch or deploys. If the outcome is unclear, check the remote first.

</details>

### A Bot replied but the lead cannot verify it

After upgrading the plugin, open **Skills → Scheduler versions → Review updates**. Sync the scheduler when idle. If an active assignment prevents a recognized engine update, select **Show review instructions** and copy the instructions to the **original coordinating lead chat**. That chat can use the bundled scheduler to verify the existing delivery. The panel sends no messages and leaves shared files and queued updates untouched. Review custom script conflicts separately. If your only change to `scripts/engine.cjs` was a workaround for business rejections, compare the versions when idle and restore **only that file** after confirming the differences. Sync the remaining updates and refresh the team's guide. Other custom edits need a manual merge.

Do not resend the answer or recreate the item. Verification checks the original assignment, Run, chats and receipt. A structured `status` with `botAnswer` can be a final reply. Progress and unanswered notices cannot. Inbox reads start with 100 messages and expand to 500, 2,000 and 8,000 on a miss. Host limits, oversized responses or missing evidence leave the result unconfirmed.

## Shared Skills

Engineering teams keep all 16 built-in Skills. General teams start with six team-specific guides for coordination, handoffs, approvals, resources, progress and recovery. Select **Browse engineering Skills** in the team matrix or role editor to add a specialist Skill. Collapsing the list keeps assigned, mounted, edited and workflow-referenced Skills visible. A workflow step can require a Skill assigned to its role.

On a new general team, use **Install and link missing Skills** to link the dedicated Bots to their team’s instructions. The scheduler scripts remain shared. Existing teams keep their current links after upgrading. To switch an existing shared link, review the guide in **Manage Skills** and select **Apply to team Bots**. A Bot shared by two teams needs separate bindings before their instructions can differ.

**Team matrix** shows the intended configuration. **Local mounts** shows the links in each Bot’s directory. The example has 55 shared links across eight roles. The code review row is empty because this team has not added a reviewer.

Select a Skill label to filter the catalog. Select it again to clear the filter. Press Enter or type a comma to add a label. Team labels organize teams. In a general workflow, select a label to publish an exact routing rule. The current step and its published role binding determine the Bot. If the step requires a Skill, the scheduler checks its mount before dispatch.

![The Skills panel compares local and bundled scheduler versions and shows shared links for eight Bots.](docs/images/skills-en.png)

<details>
<summary>Compare mounts, edit instructions and reset one Skill</summary>

- **Team matrix** saves your selections in plugin storage. Resetting the matrix only affects the current team. Bot bindings, custom workflows and Skill contents stay intact.
- **Local mounts** distinguishes shared files, team copies and independent folders. Bind a dedicated Bot before changing a shared Bot’s links.
- **Manage Skills** stores text and tags per team. Engineering guides retain their inherited local baseline. The six general guides use separate defaults and keep existing team drafts. Saving or resetting updates only the current team’s draft.
- **Apply to team Bots** writes to `~/.orca-rd/teams/<teamId>/skills/` and updates the links for dedicated Bots after confirmation. Shared files and independent directories stay intact. Apply again after resetting a draft. Existing chats may need to reload.
- **Scheduler versions** shows the core guide, scheduler scripts and references separately. A blue **Customized (4)** means four local files are preserved. No update is needed. Select **View details** and compare the versions line by line or read either full file. **Reset this file** requires confirmation and replaces only the selected shared file for all linked teams.
- **Review updates** lets you restore missing files and upgrade recognized versions. Local customizations stay in place. Edits to both versions appear as conflicts. Unrecognized script changes or unverifiable files block the entire update. If a write fails, Podweft attempts to roll back the batch. Existing chats may need to reload the guide.
- **Sync when idle** queues one confirmed update while assignments are active. You can close the panel or cancel in Skills. Podweft checks all teams on ledger changes, startup and Skills refresh. It waits through handoffs from development to QA. Ordinary planning and approval waits with no active assignments allow an update. Changes to local or bundled files pause the request for review. This does not interrupt work, wake Bots or schedule periodic checks.

If another window saved a newer configuration, reload it before editing again. Stale changes cannot overwrite it.

</details>

## Local resources

**Resources → Allocations** shows which Bot holds each account. In this example four of five execution slots are occupied, but only three accounts are in use. Investigating inventory callbacks requires no login. Two QA chats use separate pools for rule testing and support integration.

<details open>
<summary>Inspect active work, account availability and project settings</summary>

![Four active assignments use three logins. The pool overview shows the remaining capacity.](docs/images/resources-en.png)

Saving a form updates the local scheduler configuration. Teams share resources on the same machine. If another window changes the configuration, refresh before saving.

- **Pools** group accounts by HTTP or HTTPS login site. Changing the shared authentication domain affects all sites and requires confirmation. The machine-wide concurrency limit lives in the policy in `projects.json`. Browser capacity and idle thresholds are planning hints.
- **Accounts** lists logins by pool with search, filters and pagination. Credentials stay in the local `account-pools.json`. Existing passwords are never displayed. Enter the password again when changing a login name or site. A **Review needed** flag can mean sign-out was unconfirmed. After verifying sign-out, select **Mark available**. Accounts sharing a domain and login share availability. You can edit an occupied account’s password, notes or future availability without changing its current assignment.
- **Environments** stores application URLs, service names, Jenkins jobs, Kubernetes workloads and Nacos settings in `environments.json`. You can duplicate an environment. Saving makes no remote changes.
- **Projects** stores directories, aliases, remotes, personal and integration branches, and defaults in `projects.json`. Active requests protect the settings they depend on. Pool display names, planning notes and project associations live in the `podweft:resources` ledger entry. Login sites determine account allocation.
- **Allocations** shows the role, task, start time and login for each reservation. Select a pool to manage its accounts.

</details>

## Uninstall and cleanup

Detach any managed Bot links in Skills before disabling or uninstalling Podweft in Orca. Podweft does not delete local work automatically. Review each path before deleting it.

- Detach Podweft-managed links from `~/.orca/bots/*/skills/<skill-id>` in **Skills → Local mounts**. Remove only verified Podweft links resolving to `~/.agents/skills/<skill-id>` or `~/.orca-rd/teams/<teamId>/skills/<skill-id>`. Leave real directories and links owned by another tool.
- Remove an unmodified bundled Skill from `~/.agents/skills/<skill-id>` only after all Bot links are detached. This includes executable scheduler files under `~/.agents/skills/rd-orchestrator/`. Keep edited Skills and copy needed text first.
- Team copies live under `~/.orca-rd/teams/<teamId>/skills/`. Remove a copy only after checking that no Bot uses it and it has no team-only edits.
- `~/.orca-rd/` also contains the task ledger, resources, pending synchronization state and run records. Do not delete the whole directory when removing Skills.
- Uninstalling Podweft does not close Orca chats, delete native items, stop Bots or remove external project files.

After cleanup, restart Orca and confirm that no Bot points to a removed Skill.

## Compatibility and permissions

| Component | Requirements and behavior |
| --- | --- |
| macOS (experimental) | On Windows, [dispatch and receipt tests](tests/macos-round.test.ts) simulate the Orca CLI with a real SQLite ledger. [Worktree tests](tests/delivery.test.ts) use a temporary Git repository with simulated `ps` and `lsof` results. Message delivery and worktree cleanup still need verification in Orca on a Mac. |
| Panel settings | `storage:own` stores teams, roles, draft workflows, language and Skill overrides. |
| Session events | Optional `agent:read` access allows refreshes on `agent.status.changed`. Without it, file changes and manual refresh still work. A completed turn alone cannot establish acceptance. |
| Local CLI | Podweft uses the selected instance and its configured installation paths. If unavailable, it keeps that selection. You can still read the local ledger offline. |
| Installation checks | The wizard displays the CLI runtime version and SQLite `user_version` values. It checks response fields, tables, columns, keys and write layouts even when version information is missing. |
| Task ledger | You can initialize a missing `state.sqlite`. Older readable layouts retain history and first-task status. Incompatible layouts disable first-task submission. Keep the original file if a read fails. Podweft does not migrate the database automatically. |
| Native items | If `bot-items.sqlite` lacks event or linking fields, only readable status data can be mirrored. If basic status fields are missing, check the item directly in Orca. Team setup remains available. |
| Session history | Podweft checks `agent-session-domain.db` separately for activity, token attribution, native assignments, context usage, diagnostics and session status. Missing fields only disable affected features. If an idle session cannot be confirmed, the workspace stays reserved. |
| Installed Skills | Updating the plugin leaves shared files untouched. Review and confirm scheduler updates in Skills. New scheduler features require matching scripts. |
| Handoffs | Results go to the coordinating chat through the original assignment. A timeout preserves the result. Check delivery before any follow-up. |

## Local data and side effects

Podweft runs a trusted Worker with your local user permissions. It reads the ledger, Orca chat mappings, local run records, Bot directories and Skills. It calls the local CLI to open the sidebar, list Bots and locate chats. The plugin does not run scheduled inspections or remote deployments. Team creation requests, reviewer requests, the first task and optional workspace notifications can start Bot turns and use model credits.

The ledger is stored at `~/.orca-rd/state.sqlite`. The account pool and run records also stay local. Resource details load on demand. Queries omit passwords. Redact login names, internal addresses, paths and request details before sharing screenshots.

The scheduler checks manual completion when requesting a workspace or reconciling work. To check native item changes immediately while the plugin is running, create an empty `~/.orca-rd/manual-workspace-events.enabled` file. Remove it to disable this behavior. Podweft only releases a primary workspace after verifying that handoff is safe. An eligible waiting request can receive one notification in its original lead chat. The event handler does not switch branches, delete files, trigger builds or deploy services.

## Development

### Scheduler diagnostics

The bundled `rd.cjs`, `coord.cjs` and `recover_all.cjs` commands report failures as JSON with exit code 2. Use `code` for automation. Existing `error`, `next` and validation `issues` remain available. Add `--lang en` or set `PODWEFT_LANG=en` for English error summaries and recovery guidance. An explicit flag overrides the environment. Chinese remains the default. This setting leaves successful task output, history and Bot messages unchanged.

For `stale_request`, read the original request again. For `partial_steps`, check `completed` before continuing. For `orca_unconfirmed`, check the original recipient and message without resending. For `orca_incompatible`, check the reported `field` against the local CLI version. Less common rules may use the general `operation_blocked` summary.

### Local checks

The 0.3.x series focuses on fixes, compatibility, maintenance and regression testing. New roles, scheduling modes and host permissions are evaluated separately.

Use Node.js 22.16 or later. The repository tracks `worker.mjs`, `src/panel.js` and `skills/rd-orchestrator/scripts/engine.cjs` so users can install directly from Git tags. GitHub collapses these generated diffs by default. Reviewers can expand them when needed.

Edit the TypeScript sources, run `npm run build`, and commit any changed bundles with their sources. If bundles conflict during a merge, resolve the source changes first and rebuild instead of editing the bundles by hand.

`npm run build:check` compares the bundles byte for byte with an in-memory build without changing files.

```powershell
npm ci
npm run check
# Install Chromium before the first browser test
npx playwright-core install chromium
npm run test:panel
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

| Command | Purpose |
| --- | --- |
| `npm run preview` | Export a single offline HTML demo with sample data, scripts and styles. Share it without Orca. To choose a new file, use `npm run preview -- demo.html`. |
| `npm run lint` | Check TypeScript sources and tests with ESLint. The panel and scheduler disallow explicit `any`. |
| `npm run format` / `npm run format:check` | Format source files or check formatting only. |
| `npm run test:coverage` | Measure lines, branches and functions in `scheduler/`, `engine/`, `host/`, `worker.ts` and `library.ts`. The summary is in `coverage/coverage-summary.json`. Browser interactions and bundled subprocesses are checked separately. |
| `npm run test:cli` | With Orca running, verify local `status`, `bot list` and `plugin list` responses. It reports versions, command results and incompatible field names without sending messages or assigning work. |
| `npm run status-events -- on` / `npm run status-events -- off` | Opt into or out of session events in a development checkout. This changes the manifest. Orca pauses the plugin until you approve the updated access. |

For additional read-only checks, run `npm run test:cli -- --bot <name> --item <number> --run <run_id> --databases` with values from an existing test case. This checks chat and item lists, a single item, the selected Run inbox and SQLite capabilities. Empty lists are reported as skipped. Add `--snapshot` to print a sanitized fixture for review. Only known fields and placeholder values are included, along with the Orca version. Keep raw replies local.

Windows and macOS CI check types, lint, formatting, bundle consistency and browser interactions. Windows enforces a 90% overall line coverage floor. It replays the sanitized fixture offline.

- `worker.ts` handles Orca messages, caching and file events. `host/` and `library.ts` manage role templates, Bot instructions and Skill links.
- `src/ui/` and `src/model.ts` implement the Vue 3 panel, timeline and replay. Use Vue render functions and pass dynamic content as text. Register fixed labels in `src/ui/i18n.ts` and call `msg` at render time. Use `tr` for dynamic or legacy labels that may need to retain the original text.
- `engine/` uses Node’s SQLite support to read the ledger, calculate usage, store resource settings and process optional manual completion events.
- `skills/` contains Bot instructions and supporting tools. Updating the plugin preserves installed Skills and Bot configuration.

Tests use temporary ledgers and Git repositories, simulated Bots and isolated storage. Keep local `.orca/` screenshots, real accounts and run data out of commits.

## License

Podweft is distributed under the [MIT license](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for the bundled Vue runtime and Zod Mini.

Copyright © 2026 [CY-9497](https://github.com/CY-9497).
