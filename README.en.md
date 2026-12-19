# dsh-agent-studio

[![Docs](https://img.shields.io/badge/docs-thissensen.github.io%2Fdsh--agent--studio-blue)](https://thissensen.github.io/dsh-agent-studio/)
[![npm version](https://img.shields.io/npm/v/dsh-agent-studio?logo=npm&logoColor=white&color=cb3837)](https://www.npmjs.com/package/dsh-agent-studio)
[![CI](https://github.com/thissensen/dsh-agent-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/thissensen/dsh-agent-studio/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/thissensen/dsh-agent-studio?color=3da639)](./LICENSE)

[简体中文](README.md) · **English** · [Documentation](https://thissensen.github.io/dsh-agent-studio/)

A visual configuration plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): **configure an agent's prompt, tools, visible skills and subagents precisely, from a UI — assembling a team of them is just as easy.**

Every turn, the model sees three things: the **system prompt**, the **tool catalog**, and the **skill catalog**. The more plugins, tools and MCP servers you install, the bigger those three get, and the worse the model performs. On top of that, DSH's subagent configuration is bare-bones: there is no easy way to give a subagent its own prompt, tools, skills, model or reasoning effort.

This plugin fixes both. It turns an agent into bricks you can assemble freely: prompt, tools, skills, model. **Subagents get the same treatment**, presets can be created on the spot, and how tools are presented is a per-preset choice of three modes (deployment default / native / PTC), switched right in the top bar. A subagent can also carry a fallback chain across providers: a failure moves down the chain, the switch leaves a visible notice in the conversation, and the main agent always stays on the model you pick in the chat window.

Its configuration **lives in the plugin's own data**, it leaves the host's existing presets untouched, and uninstalling restores everything.

It pairs well with [dsh-context](https://github.com/bowenliang123/dsh-context), which shows you what prompt, tools and skills a turn actually carried.

## What it solves

| The problem you hit | Platform default | With this plugin |
| --- | --- | --- |
| The system prompt grows and grows, and you can neither turn it off nor use it | Whatever sections the preset registers gets delivered | Write a whitelist per agent; anything not on it stays out |
| Too many tools, and the model can't pick well | The full tool surface of everything installed | Pick the ones this agent needs, put the rest away |
| Many skills, no good way to manage them | Every `modelInvocable` skill enters the catalog | Check the ones you want; the model can't see the rest |
| A runtime snapshot is pushed into every step | Injected by the platform, with no switch | A per-agent switch — turn the optional part off and stop paying for it |
| Subagents can only inherit the parent wholesale, eating a lot of context | The official `subagent` has no entry identity and no per-role trimming | Configure each subagent on its own: model / prompt / tools / skills / background mode |
| Subagent presentation is hard to pin down | The platform follows the root-registry row mounted in the preset; the panel offers no choice | A subagent's presentation is decided by its own preset (platform mechanism); switch three modes per preset in the panel |
| Different jobs want different prompts, tools and skills, and switching is a chore | A preset only swaps the prompt; tools and skills stay one global set | Switch the agent bound to that preset, and you're done |
| A local model is short on context and barely lasts a few turns | You cannot clear the prompt out entirely; you have to hand-build a preset | Create an agent with nothing loaded and bind it to the preset — a truly empty prompt |
| A subagent's model gets rate-limited or goes down, and the whole turn fails | Retries within one provider up to a limit, then gives up | Give that subagent a chain of fallback models (possibly across providers): failures move down the chain, and a switch leaves a visible notice in the conversation |

## Install

Three routes — take the one that fits your setup: npm when you are online, the GitHub Release package for
offline or air-gapped setups, and source if you want to change the code.

### From npm

```sh
dsh plugin --profile web add dsh-agent-studio
```

### From a GitHub Release

Download `dsh-agent-studio-<version>.tgz` from [Releases](https://github.com/thissensen/dsh-agent-studio/releases). It is the very artifact npm serves, with the `lib/` and `client/` build output already inside — no build step:

```sh
dsh plugin --profile web add "./dsh-agent-studio-0.2.5.tgz"
```

The file can live in any directory as long as the path is right (`./` or an absolute path); swap in whatever version you actually downloaded. **Use this route for offline or air-gapped setups.**

### From source

```sh
git clone https://github.com/thissensen/dsh-agent-studio.git dsh-agent-studio
cd dsh-agent-studio

pnpm install                      # devDependencies only; the peers are host packages, not from the registry
node scripts/link-deps.mjs web    # link the host's @deepseek-ai/* into this project's node_modules
dsh plugin --profile web add "link:<absolute path to this directory>"
```

You can also unpack the source archive (`Source code (zip)`) from the Release page instead of cloning — the steps after that are identical.

All three routes end the same way: **restart DSH once** and look for the panel under **Settings → Agent Studio**.

- With a `link:` install, edits to `lib/` take effect immediately; **edits to the panel (`client/parts/panel.js`) just need a page refresh**.
- Changing entry fields in `package.json` (`main` / `exports` / `dsh.*`) does require a restart.
- `--profile` takes `web` (the pure web build) or `desktop`. The desktop app is the web build plus an Electron shell, so the host half needs no changes at all.

### Uninstall

```sh
dsh plugin --profile web remove dsh-agent-studio
```

Nothing is left behind in the host configuration. The presets were never touched, and everything else lives in the plugin's own data.

## Panel preview

Every screen ships in a light and a dark variant:

<p align="center">
  <img src="assets/panel-overview-light.png" width="49%" alt="Agent details: preset binding and agent identity">
  <img src="assets/panel-overview-dark.png" width="49%" alt="Agent details (dark)">
</p>

> The screenshot predates the current UI: import / export now share one checkbox tree in the top bar, and the background modes are down to two (Non-blocking / Blocking).

<img src="assets/agent-detail.png" width="520" alt="A full agent detail view">

<img src="assets/prompt-set.png" width="620" alt="Prompt set: section list, PTC-only marks, custom and platform presets">

<img src="assets/tool-set.png" width="420" alt="Tool set: tool candidates grouped by source">

<img src="assets/skill-set.png" width="480" alt="Skill set: candidate skills grouped by source">

| Area | What it does |
| --- | --- |
| Agent pool (left) | One row per agent: bound preset, loaded sets, subagent roster |
| Set libraries (left) | The three set pools: create, copy, rename, delete |
| Details (right) | Pick a set → edit its members; pick an agent → load sets, set the model and background mode, attach subagents, toggle the snapshot switch |
| Top bar | Preset tabs plus new / delete preset, preset presentation, main-agent binding, import / export (both use the same checkbox tree; the export is the draft, including unsaved changes) |
| Bottom bar | Two switches (Register on main page / Lift the PTC 120-second cap), save state and save changes |

Import picks a file first and then lets you check the items to merge into the draft; export uses the same tree to pick pools and items (**the four pools only — no preset bindings or switches**). The **"Overwrite same ids"** switch in that tree decides whether a colliding id is overwritten or fails the whole import (off by default = fail). Import only merges into the draft — nothing is written until you save.

**Register on main page**: when on, the Agent Studio panel shows up on the home page and its entry appears in the left sidebar; when off, both disappear (the main area returns to the conversation page) and you can reopen it from **Settings → Agent Studio** at any time. It is a global switch, unrelated to the draft, and takes effect immediately.

Before an id is renamed, the panel lists everyone referencing it, and the rename updates every reference — no dangling references are left behind.

## Four pools, independent of each other

Four kinds of configuration objects, each minding its own business, referencing each other many-to-many. A set you build once can be loaded into any number of agents.

| Pool | What it is for |
| --- | --- |
| **Agents** | Which preset it binds to; prompt, tools, skills, subagent roster — plus the model and reasoning effort to use when it acts as a subagent |
| **Prompt sets** `promptSets` | An ordered list of prompts; you set the order |
| **Tool sets** `toolSets` | Tool names — both plugin tools and MCP tools |
| **Skill sets** `skillSets` | A skill list deciding which ones the model may invoke on its own |

- **Loading** attaches a set to an agent. Two sets loaded by the same agent must not overlap — the panel and the write endpoint each block that.
- **Binding** attaches a preset to an agent, and that preset is then managed by it.

## Semantics

A binding takes over. The same rule on all three surfaces: **loading nothing means nothing**.

| Concept | Rule |
| --- | --- |
| Preset binding | The bound preset's prompt, tools, skills and subagents all go to this agent; unbind and everything is back to normal |
| Prompt sets | Loading none at all = an empty prompt is delivered |
| Tool sets | Loading none at all = no tools at all |
| Skill sets | Loading none at all = no skills exposed; load one and only the checked ones are |

## Automatic fallback for subagents: the relay layer (optional)

Give an agent a chain of **fallback models**, and when that agent is dispatched **as a subagent** a failing primary is followed down the chain. The plugin does this by registering one extra provider, **"中转 / Relay"**, in the chat model picker: every agent with a fallback chain shows up there as one entry (named after the agent, with the chain itself in its description), and dispatch goes through it. Candidate switching happens entirely inside the plugin, so the identity the platform sees never changes and the session's retry chain stays intact.

- **Subagents only.** The main agent always runs the model you picked in the chat window; it is **never downgraded automatically**, and the primary model plus fallbacks configured here apply to subagents alone.
- **Retries**: an upper bound **per candidate**, default 5 (aligned with the platform default). Retryable errors (empty response / rate limit / server error / timeout / transport) are retried on the current candidate up to that bound before moving on; quota exhaustion, bad credentials and the like move on immediately.
- **How the chain is ordered**: the agent's own primary model (left empty = the parent session's model at dispatch time becomes the primary), then its fallbacks (the same provider + model counts once). **A primary that is only half filled in**, or fallbacks that boil down to nothing after de-duplication, keeps that agent **out of the relay** — dispatch then behaves exactly as before. When the parent session itself runs on the relay, the subagent simply inherits the parent's route and the parent's chain is the one that decides.
- **Visible**: retries are written into the session (the "retrying model request (N/M)" line in the chat UI comes from it), and a switch leaves a visible notice in the conversation: `[model fallback: <A> failed (<code>); the session continues with <B>]`.
- **What failure looks like**: the whole chain exhausted = that request fails for good (same as the platform). After a switch the session **does not switch back on its own**.
- **No fake models in settings**: the panel's model picker lists real providers only; relay entries show up **in the chat picker alone**.
- **Your configuration needs no changes**: `model`, `maxRetries` and `fallbacks` mean exactly what they meant before.

## Quick start

1. **Open the panel**: Settings → Agent Studio. The agent pool and the three set libraries (prompt / tool / skill) are on the left, details on the right.
2. **Create a prompt set** and add sections. There are two kinds:
   - **Platform preset**: references a section the platform registers itself; its body follows platform upgrades and is read-only here;
   - **Custom**: your own body, supporting the platform's registered `{{variable}}` interpolation. Writing a variable the platform has not registered fails that request outright.
3. **Create a tool set** and check the tools you want to keep. `skill` is required — without it the model cannot invoke skills on its own.
4. **Create a skill set** and check the skills to expose. Candidates are grouped by source, collapsible, and whole groups can be checked at once — opening the panel queries the official skill service right away, no message needed first.
5. **Create an agent**: name it and write its note (when it acts as a subagent, the model picks by that note), load the sets above, pick its background mode (Non-blocking / Blocking). **Presentation is switched per preset in the top bar**, not here. **Dispatch is always a batch of `tasks`** (a single dispatch is a one-entry array); whether it waits is decided by the target agent's own background mode. The subagent roster lives here too. Give it a chain of **fallback models** too if you want — it kicks in only when the agent is dispatched as a subagent (see the section above; optional).
6. **Bind** that agent to a platform preset.
7. **Save.** Nothing is written until you press save — **don't forget it**.

Once saved, open a new conversation with that preset and it is in effect.

## Configuration and data

Configuration lives in the plugin's own settings namespace `agent-studio` (in the user's `settings.yaml`). The model is four keys plus one binding:

```yaml
agent-studio:
  agents:        # agent pool
    - id: reviewer
      name: Code review
      note: Read-only review and advice   # when used as a subagent, the model picks by this
      model: { provider: deepseek, model: deepseek-v4.1-flash, reasoningEffort: medium }
      maxRetries: 5                   # per-candidate retry bound for the relay layer (default 5)
      fallbacks:                      # the fallback chain (possibly across providers); empty = stays out of the relay
        - { provider: senseaudio, model: glm-5.3-flash }
      background: foreground          # always-background | foreground
      promptSets: [review-sections]   # ordered: list order is the delivery order (platform sections keep their slots as anchors)
      toolSets: [read-only]
      skillSets: [review-skills]
      children: [tester]              # the subagents it may delegate to
  promptSets:    # prompt sets: ordered sections; with text = custom, without = references a platform preset
  toolSets:      # tool sets: tool names
  skillSets:     # skill sets: skill names
  runtimeContextOff: [reviewer]       # these agents drop the optional part of the runtime snapshot; required items still ship
  bindings:
    presets: [{ presetId: standard, agentId: reviewer }]   # preset → main agent
```

The two switches in the save row correspond to two top-level keys (unrelated to the draft): `mountMainPage` (Register on main page) and `ptcBreakLimit` (Lift the PTC 120-second cap, on by default). Both are **interface preferences** — a click writes them immediately, and they never enter the panel draft.

**All of these lists are arrays, not dictionaries.** The settings service merges objects recursively but replaces arrays wholesale, so with dictionaries the panel could never delete a member. The price is that id uniqueness is on us: the panel and the write endpoint both enforce it.

## Compatibility

- **Target environment**: the pure web build (`dsh --profile web`) and the desktop build (`dsh --profile desktop`) both work — the desktop app is the web build plus an Electron shell, so the host half is identical and the platform version requirement is the same.
- **Host services it depends on**: seven platform packages are listed in `peerDependencies` **with version ranges** (`>=0.3.0-rc.1`, the same range as `engines.dsh`) — that is what the plugin market and the platform use to decide whether the plugin may be installed: an old DSH gets the update blocked and the bundle skipped at startup instead of ending up with a plugin that will not start. Only `schemastery` is optional. The floor is the **minimum version for full functionality**: presentation is decided by the **root-registry** row a preset mounts (`@deepseek-ai/dsh-tool-registry-native` / `-ptc`), and the tool surface is narrowed with `restrict({ deny })` in the agent creation window, with `guard()` underneath for the residual surface of direct model calls only (nested sub-calls inside a PTC program are let through). The two root-registry packages stay out of `peerDependencies` — the plugin only writes that one row into preset compositions and never imports them.
- **Interface language and theme** follow the platform; Chinese and English copy ship with it, and both dark and light themes are supported.
- **The client half has no build step**: `client/index.js` is the shell (loaded at startup) and `client/parts/panel.js` is the panel (served on demand by a host route).

### Known limits

- **Sections cannot be rewritten under minimal-style presets.** Their persona section carries `complete: true`, meaning "this is the whole prompt, stop splicing". After the assembly waterfall returns, the platform forces the section list back to that one section, so whatever whitelist the plugin computed inside the waterfall is overwritten — that single section is always what ships. That is platform design, not a plugin defect, and since only one section was ever in play the practical loss is small. The tool and skill surfaces have no such post-processing, and `standard` / `code` / `cordis` and other regular presets behave normally.
- **Delegation uses the plugin's own tools**: `studio_list_subagents` computes the roster live, `studio_delegate` dispatches by agent id — **only through it do a subagent's own settings (prompt / tools / skills / model) resolve to its identity and take effect**. The official `subagent` tool gets no special treatment — it is granted only when a tool set names it; leave it out and native mode still shows it (the `guard()` rejects the direct call) while PTC mode never shows it at all (though a hard-coded `tools.subagent(...)` inside a PTC program still executes). Even when it is named, the subagents it starts are never registered, so they only ever run with the surface of the main agent bound to that preset.
- **Identity stays exact even when several subagents are dispatched at once.** Every dispatch pre-generates the child session id *before* the call — both the blocking and the non-blocking mode are resumable child sessions — so the session-to-agent mapping is written before the child is created. The platform's `agent/created` event does not say which dispatch triggered the creation, so the identity has to be written before the dispatch.
- **There is one way to dispatch: a batch of `tasks`, and waiting depends on the targets.** `studio_delegate` has a single entry point, the `tasks` array (a single dispatch is a one-entry array): there is no single-dispatch parameter and no "run it in the background" parameter — whether the batch blocks is decided by each target agent's own **background mode**, and the test is an OR: **one Blocking entry makes the whole batch block**. The cost is that the non-blocking entries get carried along with the batch (one tool call can only hand back one result — a deliberate trade-off).
  - **No entry blocks ⇒ `{ kind: 'started', items }`**: the call returns at once, and each subagent's finish is delivered as its own settlement message from the **platform**, carrying its full closing text. Each item is `{ agent, subagentId?, description?, error? }`; an entry that failed to start has no `subagentId` and carries an `error`.
  - **At least one entry blocks ⇒ `{ kind: 'foreground-batch', results, filePath?, fileError? }`**: the whole batch starts together and waits together, returning once everything has settled; each item is `{ agent, ok, subagentId?, description?, error? }`. The batch itself has no limit, but the platform caps how many subagents run at once (adjustable in the platform settings); entries over the cap each come back as an error telling you to **re-dispatch that one on its own**, while the rest keep running — one failure does not take the batch down.
  - **A blocking batch's result is always written to disk; the conversation keeps one line pointing at it.** The batch is written to one `.md` under the system temp directory — `<system temp>/dsh-agent-studio/<short hash of the session id>/delegate-<UTC timestamp>.md` — and that path comes back as the top-level `filePath`. The file holds the **bodies of the successful entries**, one section per original index; failed entries have no body, their reason stays in the result. What the model sees in the conversation is that one path line: `本批结果已写入：<path>（共 N 项：M 成功 · K 失败）` (the plugin's runtime copy is Chinese, so the line itself reads Chinese), plus one line per failed entry (`【index】agent (name) — label · 失败 · reason`), and one more line `子代理：【index】<id>、…` listing every subagent session of this batch you can keep talking to (entries that failed to start have no id and stay off that line). **Bodies never enter the conversation** — read the file by that path if you need them; `results` never carries the bodies either (not even when the write fails). When the write fails the result carries `fileError` instead and that line reports the reason: `文件没写成（<reason>）（共 N 项：M 成功 · K 失败）`. The plugin **never cleans these files up**.
- **Tool candidates no longer need a prior conversation.** A registered preset is activated immediately, so the panel reads that preset's current tool surface directly (`GET /tools?preset=`); only when that read fails (no tool service, broken preset) does it fall back to the per-preset on-disk observation cache.
- **Automatic fallback applies to subagents only.** An agent enters the relay once it has a whole chain (a complete primary plus at least one different fallback), and only then is dispatch routed through it; the plugin never rewrites the main agent's requests — that side always runs the model you picked in the chat window. **An agent with an empty primary also enters the relay**: its primary is whatever route the parent session was on at dispatch time (it never shows up in the chat picker). An exhausted chain still fails that request, same as the platform.
- **"Lift the PTC 120-second cap" is process-wide, and it is on by default.** It sits to the right of Register on main page in the save row and writes itself as soon as you click — it never enters the draft: it raises the budget of PTC-mode `run_code` programs from the default 120 seconds to the platform timer limit (about 24.8 days). Three things to remember: ① it applies only to PTC mode, and it is **process-wide** — the main agent, subagents and every program are lifted together; ② time spent waiting on background jobs and on nested tools draws from this same budget; ③ with it on, a broken infinite loop will hardly ever stop by itself — you have to interrupt it. It is on by default because Blocking dispatches often wait longer than 120 seconds.
- **Tools registered on the agent's own layer are visible but not directly callable when no tool set names them.** `restrict()` deliberately covers only the inherited surface, so it cannot take those away, and declaration-level trimming has no hook once the waterfall has run — `guard()` rejects the call instead, and only direct calls: under native mode the model can see them but cannot call them, and under PTC those declarations are trimmed out of the `tools:sdk` body, so the model never sees them — though a hard-coded tool name inside a PTC program still reaches them (`guard()` lets nested sub-calls through; an accepted cost). The platform-shipped delegation and team tools (`subagent` / `send_message` / `list_agents` and the rest of that family) are typical members of it: their names are all among the tool candidates, so the user can tick them and they go through tool sets like everything else. **Only two mechanism tools are exempt: `run_code` and `structured_output`** — the test is one sentence: can the user tick it? only what cannot be ticked is exempt.

## Upgrading from the previous release

- **Only DSH `0.3.0-rc.1` and above is supported** — there is no compatibility branch for older platforms.
- **Upgrade the platform first, then the plugin**: when the plugin's floor is above the platform you run, the startup gate skips the whole bundle — the plugin looks gone rather than crashing. 0.3.0-rc.1 of the platform ships only on npm's `next` channel while `latest` still sits on 0.2.2-rc.5 — installing from `latest` never reaches this plugin's floor. Check the tags once before installing:

  ```sh
  npm view @deepseek-ai/dsh dist-tags          # expect next = 0.3.0-rc.1 (`latest` is still 0.2.2-rc.5)
  npm install @deepseek-ai/dsh@next            # or spell it out: @deepseek-ai/dsh@0.3.0-rc.1
  ```

  Once the platform is on 0.3.0-rc.1, install the plugin with the command under Install above — platform first, plugin second, still.
- **The per-agent presentation switch is gone**: the old `toolPresentation` key no longer takes effect, and you do not have to clean it up by hand.
- **Presentation is now per preset, in three modes** (deployment default / native / PTC), switched from the top bar; a change applies only to sessions created or re-bound afterwards.
- **Old declarations are recognised, but only the current form is ever written**: a preset that declares its presentation through `@deepseek-ai/dsh-agent-tool-presentation` is labelled "Native (legacy form)" / "PTC (legacy form)"; picking a new mode once rewrites it to the current form, and picking "Deployment default" removes every presentation row of that preset, legacy or current. For presets the plugin itself created, the two wrong row names written by 0.2.x (the platform never shipped those packages) are rewritten to `@deepseek-ai/dsh-tool-registry-*` at startup; legacy rows you wrote by hand are left alone and only logged.

## Upgrade note: dispatch has a new shape

Four breaking changes to read before you upgrade:

- **An old "AI decides" now reads as Non-blocking.** Background modes are down to two (Non-blocking / Blocking); the old third value `model-decides` is read as Non-blocking — a **behavior flip**: it used to let the model decide on the spot whether to wait, and now it never waits.
- **The "Merge subagent results" switch is gone and batching is always available.** The `mergeSubagentResults` field no longer exists; `studio_delegate` always takes a batch of `tasks`, with no switch to turn on first.
- **The `run_in_background` parameter and the single-dispatch parameters are deleted.** `agent` / `prompt` went with it: the model must use `tasks` (a single dispatch is a one-entry array), and whether it waits depends only on each target agent's own background mode.
- **Background batches no longer send a summary, and "spill only when too long" became "always write a file".** Background batches, `batchId` and the summary message are all gone, replaced by the platform's own **per-subagent settlement notices** — one per subagent, each carrying its full closing text. The old spill-to-disk behaviour (write a file only when the result was too long) is gone too: every blocking batch now writes one file, and the conversation keeps only the path line, the subagent line and the list of failed entries (see Known limits).

## Layout

```
lib/                  host-half output (the package's real entry; tsc from src/host/)
  index.js            entry: observation layer + routes + apply layer + delegation tools
  config.js           the four-pool schema + load-overlap check (single source of truth for the data model)
  preset.js           the one way to ask "which preset is this agent on"
  observe.js          read-only observation layer at assembly time
  cache.js            on-disk cache of observations (used when the live `/tools` endpoint cannot be read)
  apply.js            the apply layer (main-agent assembly + subagent creation window)
  delegate.js         delegation tools + subagent identity registry (session id → agent)
  delegate-batch.js   blocking-batch path line and on-disk layout (one line + subagent line + failed-entry list, one section per entry)
  relay.js            the relay layer: "one agent = one candidate chain" as a virtual provider the platform knows
  relay-state.js      relay state machine and notice data (candidate chain / per-candidate retries / switch notice)
  presets.js          preset management (list / copy / delete, via official services)
  preset-registry.js  runtime registry for self-made presets (who registered, disposers, replay on restart)
  preset-yaml.js      the YAML dialect for preset composition declarations (one definition for read and write)
  preset-presentation.js  per-preset presentation read/write (mode detection and rewrite)
  models.js           model catalog (provider / model / reasoning effort)
  attribution.js      tool source attribution (who registered it, best-effort)
  sdk-strip.js        PTC tools:sdk declaration trimming
  ptc-budget.js       "Lift the PTC 120-second cap" (raises the PTC program budget, restores it when off)
  api.js              host-side route dispatch
  http-guard.js       HTTP request fence and response helpers
  types.js            shared types (types only, no runtime code)
client/               client-half output
  index.js            shell: module registration + runtime panel loading + failure card
  parts/panel.js      the panel (served by the host at runtime; refresh the page after editing it)
src/host/  src/client/   source of truth (tsc → lib/, vite → client/)
types/                host type declarations
assets/               screenshots used by the READMEs
scripts/              dependency linking for source installs and consistency checks used by CI
```

## Documentation

Online documentation: **<https://thissensen.github.io/dsh-agent-studio/>** (the source lives in `docs/`, a VitePress site).

For the platform itself, the authoritative references remain the
[DeepSeek Harness repository](https://github.com/deepseek-ai/deepseek-harness) and its documentation site.

## License

[MIT](LICENSE)
