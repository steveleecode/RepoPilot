# Agent capability protocol

Run `repilot capabilities` (or `repopilot capabilities`) for JSON describing the
installed CLI. Discovery does not run providers or target repository scripts.
`schemaVersion` versions the protocol; `repopilotVersion` identifies the installed
CLI. Capability booleans describe implemented functionality, not provider readiness
or authorization. `availableRoles` contains template IDs and descriptions;
`workflows` explains command invocation and when to use it. `limitations` states
host and runtime prerequisites.

```sh
repilot setup --integration codex
repilot capabilities --integration codex
repilot doctor --integration codex --json
```

Supported integration names are `codex`, `claude`, and `cursor`. Explicit
integration setup is local and noninteractive. It creates missing default policy,
maintains a marked section in `AGENTS.md`, `CLAUDE.md`, or
`.cursor/rules/repopilot.mdc`, and writes the shared manifest snapshot to
`.repopilot/capabilities/<integration>.json`. Codex setup also creates missing
specialist templates; `--agents researcher,developer,tester` selects templates.
Existing Codex configuration and templates remain untouched. Normal setup and
`codex setup` also install capability discovery guidance and the project-local
Codex skill at `.agents/skills/repopilot/SKILL.md`. Invoke it as `$repopilot` in
Codex, or let Codex select it for relevant RepoPilot tasks. This follows the
[official repository-local skill convention](https://developers.openai.com/blog/skills-agents-sdk).
The skill and `AGENTS.md` guidance use the same capability manifest. Existing
customized skills are preserved: setup reports a conflict instead of overwriting
them. Integration doctor also detects a missing or modified skill.

Use capability discovery to see what the installed version can actually do:

```sh
repopilot capabilities
repopilot capabilities --integration codex
repopilot doctor --integration codex
```

The output includes supported commands, agent role templates, workflows, and
limitations. Capability discovery is local and does not call a model. Installing
guidance helps an assistant choose supported commands; it does not execute those
commands automatically.

Setup preserves instructions outside its managed section, rejects malformed
markers and symlink destinations, and can be rerun to refresh the manifest.
Cursor's generated rule is always applied. Claude Code also receives a `/repopilot` skill at
`.claude/skills/repopilot/SKILL.md`, generated from the same manifest. Cursor uses its host
workflows through the generated rule; RepoPilot does not install or claim host
agent execution tools. All integrations share the same capability definition.

Integration doctor fails for missing or stale guidance or a manifest differing
from the installed CLI. It checks local artifacts, not whether an assistant has
loaded them. Run `repilot providers doctor` separately for provider readiness.
Host delegation, authentication, and effective host concurrency cannot be proven
by local integration files. Generated roles never imply running agents. There is
no requirement to select a fixed number of roles.

Provider-backed planning and supervised development are supported today, subject
to provider availability, repository policy and required approvals. Parallel agent
orchestration is not implemented by this protocol. Review is part of the existing
development workflow, not a new standalone command. Use the manifest's workflows
and `repilot --help` to discover supported syntax; never guess commands.

## Native agent configuration switching

Use `repilot agents switch antigravity` or `repilot agents switch codex` to generate
native agents from shared definitions. See [Agent configuration](AGENT_CONFIGURATION.md)
for importing, syncing both hosts, compatibility restrictions, and recovery.
