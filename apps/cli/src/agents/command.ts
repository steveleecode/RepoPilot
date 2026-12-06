import path from "node:path";
import { realpath, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";
import type { CliResult } from "../index.js";
import { manageAgents } from "./manager.js";
import { targetSchema, type AgentTarget } from "./types.js";

export const agentsHelp = `Usage:
  repilot agents switch [codex|antigravity] [--dry-run]
  repilot agents sync [--target codex|antigravity|all] [--dry-run]
  repilot agents import [--dry-run]
  repilot agents validate [--target codex|antigravity|all]
  repilot agents status
All commands accept --repo <path> and --json.
Switch preserves both hosts' files and saves RepoPilot's default target.
Canonical definitions live in agent-config/definitions/*.md.
No agents are executed. Host loading remains unverified.`;
export async function chooseTarget(
  input: Readable,
  output: Writable
): Promise<{ target: AgentTarget | "all"; dryRun: boolean }> {
  const rl = createInterface({ input, output, terminal: true });
  try {
    output.write(
      "Agent configuration manager\n1. OpenAI Codex\n2. Google Antigravity\n3. Both environments\n"
    );
    const answer = (await rl.question("Target [1/2/3]: ")).trim();
    const target =
      answer === "1" || answer === "codex"
        ? "codex"
        : answer === "2" || answer === "antigravity"
          ? "antigravity"
          : answer === "3" || answer === "all"
            ? "all"
            : undefined;
    if (!target) throw new Error("Select 1, 2, or 3. No files changed.");
    const preview = (await rl.question("Preview changes only? [Y/n]: ")).trim();
    if (!/^(?:y|yes|n|no)?$/i.test(preview)) throw new Error("Answer yes or no. No files changed.");
    return { target, dryRun: !/^n(?:o)?$/i.test(preview) };
  } finally {
    rl.close();
  }
}
export async function handleAgentsCommand(args: string[], cwd: string): Promise<CliResult> {
  let json = args.includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        repo: { type: "string" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        "dry-run": { type: "boolean" },
        target: { type: "string" }
      }
    });
    json = Boolean(values.json);
    if (values.help) return { exitCode: 0, output: agentsHelp };
    let action = positionals[0];
    if (!["switch", "sync", "import", "status", "validate"].includes(action ?? ""))
      throw new Error(agentsHelp);
    if (positionals.length > (action === "switch" ? 2 : 1))
      throw new Error("Unexpected positional argument.\n" + agentsHelp);
    if (values.target && action !== "sync" && action !== "validate")
      throw new Error("--target is only supported by sync and validate.");
    if (values["dry-run"] && (action === "status" || action === "validate"))
      throw new Error("This command is already read-only; omit --dry-run.");
    let target: AgentTarget | "all" | undefined;
    let dryRun = Boolean(values["dry-run"]);
    if (action === "switch") {
      if (positionals[1]) target = targetSchema.parse(positionals[1]);
      else {
        if (json || !process.stdin.isTTY || !process.stdout.isTTY)
          throw new Error("Specify codex or antigravity in non-interactive mode.");
        const choice = await chooseTarget(process.stdin, process.stdout);
        target = choice.target;
        dryRun ||= choice.dryRun;
        if (target === "all") action = "sync";
      }
    } else if (values.target)
      target = values.target === "all" ? "all" : targetSchema.parse(values.target);
    const root = await realpath(path.resolve(cwd, values.repo ?? "."));
    if (!(await stat(root)).isDirectory()) throw new Error("--repo must be a directory");
    const report = await manageAgents(
      root,
      action as "switch" | "sync" | "import" | "status" | "validate",
      { ...(target ? { target } : {}), dryRun }
    );
    const ok = report.errors.length === 0;
    return {
      exitCode: ok ? 0 : 4,
      output: json
        ? JSON.stringify({ ok, command: `agents ${action}`, dryRun, ...report }, null, 2)
        : [
            `Agent configuration: ${ok ? (dryRun ? "preview" : action) : "blocked"}`,
            `Active target: ${report.activeTarget ?? "not selected"}`,
            `Agents: ${report.agents.join(", ") || "none"}`,
            ...report.changes.map(
              (change) => `${report.applied ? "Wrote" : "Proposed"}: ${change.path}`
            ),
            ...report.warnings.map((warning) => `Warning: ${warning}`),
            ...report.errors.map((error) => `Error: ${error}`),
            "Existing source configurations preserved. No agents executed; native host loading is unverified."
          ].join("\n")
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 2, output: json ? JSON.stringify({ ok: false, error: message }) : message };
  }
}
