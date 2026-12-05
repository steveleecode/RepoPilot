# Switching native agent configurations

RepoPilot can maintain one set of agent definitions and generate native files for
Codex and Google Antigravity. This is deterministic configuration generation; it
does not start agents, authenticate a host, or change a model provider used by
`repilot run`.

```sh
repilot agents switch antigravity --dry-run
repilot agents switch antigravity
repilot agents switch codex
repilot agents sync                    # both targets, leaves default unchanged
repilot agents sync --target codex
repilot agents import                  # import existing native definitions
repilot agents status
repilot agents validate --target all
```

All commands accept `--repo <path>` and `--json`. `switch`, `sync`, and `import`
accept `--dry-run`; JSON previews include proposed before/after contents. Bare
`repilot agents switch` offers Codex, Antigravity, or both in a terminal, with a
preview by default. Noninteractive callers must specify the switch target.

`repilot setup --integration antigravity` is an alias for switching to Antigravity.
Once switched, plain `repilot setup` regenerates the selected target from canonical
definitions. For this managed setup, use agent commands and edit definitions;
legacy setup wizard flags such as `--ai` and `--agents` are not supported. Explicit
`repilot codex setup` remains the legacy Codex template installer.

## Files and ownership

| Purpose                    | Location                                    |
| -------------------------- | ------------------------------------------- |
| Canonical role definitions | `agent-config/definitions/<name>.md`        |
| Managed output hashes      | `agent-config/config.yaml`                  |
| RepoPilot default target   | `agents.target` in `.repopilot/config.yaml` |
| Codex output               | `.codex/agents/<name>.toml`                 |
| Antigravity output         | `.agents/agents/<name>.md`                  |

Antigravity's nested `<name>/agent.md` layout is also imported and retained.
The previous host's files remain in place. Selecting RepoPilot's default does not
disable the other host or change host permissions. Existing policy values and YAML
comments are retained when setting the target.

On first switch or sync, RepoPilot imports existing native agents. If none exist,
it uses its default role catalog. `import` requires native definitions and does
not synthesize defaults. Matching definitions from both hosts are merged;
conflicting instructions, names, or descriptions require manual reconciliation.
Imports preserve instructions and provider metadata semantically; native source
files remain byte-for-byte unchanged when equivalent to the generated result.
Comments and original TOML formatting are not copied into canonical metadata.

Canonical definitions are Markdown with YAML frontmatter:

```yaml
---
name: reviewer
description: Reviews code for correctness.
providers:
  codex:
    model_reasoning_effort: high
    sandbox_mode: read-only
  antigravity:
    model: inherit
    mainAgent: false
    subagent: true
    tools: [view_file, grep_search]
    commandExecutionPolicy: off
sources: []
---
Inspect the diff. Report actionable findings with evidence. Do not modify files.
```

Edit canonical definitions, then run `sync` or `switch`. Changed, missing, or
customized generated files are reported rather than overwritten. Unmanaged files
are never replaced merely because their name matches. Repeated generation is
idempotent. Removing a canonical definition does not delete any native file.

## Compatibility and permissions

Provider settings stay under their own `providers` key. Models are not translated
between GPT and Gemini. When no Antigravity settings exist, output uses inherited
models, read-only tools (`view_file`, `grep_search`), and shell execution `off`.
This intentionally limits newly converted developer/tester agents: explicitly
configure target tools and command policy before using them for implementation.

A cross-host conversion with explicit security settings or unknown source fields
is blocked until the canonical definition includes reviewed target settings.
Codex parent configuration outside the agent/model fields also requires review.
This conservative check is not a proof of permission equivalence: both hosts still
enforce their own parent permissions and user approvals. Adding explicit target
settings records the user's mapping decision; there is no blanket force flag.

The Antigravity tool validator currently recognizes only the four tool names in
Google's documented schema: `view_file`, `grep_search`, `replace_file_content`, and
`run_command`. Other tools fail validation instead of risking an invalid native
configuration. Unknown provider metadata is retained, but this is not full host
schema validation. Model availability, native discovery, and execution must be
verified in the host. Use Antigravity's `/agents` panel for the final discovery
check. See [Google's subagent documentation](https://antigravity.google/docs/subagents/).

`status` reports configuration drift. `validate` additionally checks conversion
compatibility for the requested targets; absent outputs are listed as not
installed. `repilot doctor --integration antigravity` requires the Antigravity
output to be present and compatible. None of these launches a host agent.

## Write failure recovery

All planned contents and paths are validated before mutation. Generation rejects
symlink paths and uses a write lock, per-file atomic replacement, and rollback on
ordinary write failures. An interrupted process leaves
`agent-config/.write-lock/recovery.json` containing before/after contents; inspect
that journal and restore or complete the recorded changes before removing the
lock. Do not remove the lock while a generator is still running. The group of
files is not a filesystem-wide atomic transaction.
