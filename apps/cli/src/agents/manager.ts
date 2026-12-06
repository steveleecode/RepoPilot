import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseDocument, stringify } from "yaml";
import * as TOML from "@iarna/toml";
import { z } from "zod";
import { defaultConfig, parsePolicyConfig } from "@repopilot/policy";
import { agentRoles } from "./roles.js";
import { adapters, compatibility } from "./registry.js";
import { markdown, parseMarkdown } from "./adapters/antigravity.js";
import { definitionSchema, targets, type AgentDefinition, type AgentTarget } from "./types.js";

const statePath = "agent-config/config.yaml";
const configPath = ".repopilot/config.yaml";
const managedPath = z
  .string()
  .regex(
    /^(?:\.codex\/agents\/[a-z][a-z0-9_-]{0,63}\.toml|\.agents\/agents\/[a-z][a-z0-9_-]{0,63}(?:\.md|\/agent\.md))$/
  );
const stateSchema = z
  .object({
    version: z.literal(1),
    generated: z.record(managedPath, z.string().regex(/^[a-f0-9]{64}$/)).default({})
  })
  .strict();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export interface AgentChange {
  path: string;
  before: string | null;
  after: string;
}
export interface AgentReport {
  activeTarget: AgentTarget | null;
  agents: string[];
  sources: string[];
  warnings: string[];
  errors: string[];
  changes: AgentChange[];
  applied: boolean;
}

async function safePath(root: string, relative: string): Promise<string> {
  if (path.isAbsolute(relative) || relative.split("/").some((part) => part === ".." || !part))
    throw new Error(`Unsafe path: ${relative}`);
  let current = root;
  const pieces = relative.split("/");
  for (let index = 0; index < pieces.length; index++) {
    current = path.join(current, pieces[index]!);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink() || (!info.isDirectory() && index < pieces.length - 1))
        throw new Error(`Unsafe agent path: ${relative}`);
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  return current;
}
function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
async function read(root: string, relative: string): Promise<string | null> {
  try {
    const file = await safePath(root, relative);
    const info = await lstat(file);
    if (!info.isFile() || info.size > 1_000_000)
      throw new Error(`Expected agent file under 1 MB: ${relative}`);
    return await readFile(file, "utf8");
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}
async function list(root: string, relative: string): Promise<string[]> {
  try {
    return (await readdir(await safePath(root, relative))).sort();
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}
function yaml(content: string): unknown {
  const doc = parseDocument(content, { uniqueKeys: true });
  if (doc.errors.length) throw new Error(doc.errors.map((error) => error.message).join("; "));
  return doc.toJS({ maxAliasCount: 0 }) as unknown;
}
async function discover(root: string, strict = true) {
  const agents = new Map<string, AgentDefinition>();
  const originals = new Map<string, string>();
  for (const target of targets) {
    const directory = target === "codex" ? ".codex/agents" : ".agents/agents";
    for (const entry of await list(root, directory)) {
      let relative = `${directory}/${entry}`;
      if (target === "codex" && !entry.endsWith(".toml")) continue;
      if (target === "antigravity" && !entry.endsWith(".md")) {
        const info = await lstat(await safePath(root, relative));
        if (!info.isDirectory()) continue;
        relative += "/agent.md";
      }
      const content = await read(root, relative);
      if (content === null) continue;
      const agent = adapters[target].parse(content);
      const expected = adapters[target].outputPath(agent);
      if (relative !== expected && relative !== `.agents/agents/${agent.name}/agent.md`)
        throw new Error(`Agent name and file path disagree: ${relative}`);
      const errors = adapters[target].validate(agent);
      if (errors.length) throw new Error(`${relative}: ${errors.join("; ")}`);
      const previous = agents.get(agent.name);
      if (previous) {
        if (
          previous.providers[target] ||
          (strict &&
            (previous.description !== agent.description ||
              previous.instructions !== agent.instructions))
        )
          throw new Error(
            `Conflicting definitions for ${agent.name}: ${previous.sources.join(", ")}, ${relative}. Reconcile before importing.`
          );
        previous.providers = { ...previous.providers, ...agent.providers };
        previous.sources.push(relative);
      } else {
        agent.sources = [relative];
        agents.set(agent.name, agent);
      }
      originals.set(relative, content);
    }
  }
  return { agents: [...agents.values()].sort((a, b) => a.name.localeCompare(b.name)), originals };
}
async function canonical(root: string): Promise<AgentDefinition[]> {
  const agents: AgentDefinition[] = [];
  for (const name of await list(root, "agent-config/definitions")) {
    if (!name.endsWith(".md")) continue;
    const file = `agent-config/definitions/${name}`;
    const content = await read(root, file);
    if (content === null) continue;
    const { metadata, body } = parseMarkdown(content);
    const agent = definitionSchema.parse({ ...metadata, instructions: body });
    if (name !== `${agent.name}.md` || agents.some((other) => other.name === agent.name))
      throw new Error(`Duplicate or mismatched canonical definition: ${file}`);
    agents.push(agent);
  }
  return agents;
}
export async function selectedAgentTarget(root: string): Promise<AgentTarget | undefined> {
  const content = await read(root, configPath);
  return content === null ? undefined : parsePolicyConfig(content).agents?.target;
}

export async function manageAgents(
  root: string,
  action: "switch" | "sync" | "import" | "status" | "validate",
  options: { target?: AgentTarget | "all"; dryRun?: boolean } = {}
): Promise<AgentReport> {
  const report: AgentReport = {
    activeTarget: (await selectedAgentTarget(root)) ?? null,
    agents: [],
    sources: [],
    warnings: [],
    errors: [],
    changes: [],
    applied: false
  };
  const stateContent = await read(root, statePath);
  const state =
    stateContent === null
      ? { version: 1 as const, generated: {} as Record<string, string> }
      : stateSchema.parse(yaml(stateContent));
  let definitions = await canonical(root);
  const discovered = await discover(root, definitions.length === 0 || action === "import");
  report.sources = [...discovered.originals.keys()];
  // Canonical edits may regenerate owned outputs, but must not silently ignore changed imports.
  for (const [relative, content] of discovered.originals) {
    if (state.generated[relative]) continue;
    const target = relative.startsWith(".codex/") ? "codex" : "antigravity";
    const native = adapters[target].parse(content);
    const definition = definitions.find((agent) => agent.name === native.name);
    if (
      definition &&
      definition.sources.includes(relative) &&
      !isDeepStrictEqual(native, adapters[target].parse(adapters[target].serialize(definition)))
    )
      report.errors.push(
        `Imported source differs from canonical definition: ${relative}. Reconcile it manually; no source content will be overwritten.`
      );
  }

  const initializing = definitions.length === 0;
  if (action === "import" || initializing) {
    if (!initializing && action === "import") {
      for (const agent of discovered.agents) {
        const previous = definitions.find((item) => item.name === agent.name);
        if (
          previous &&
          (previous.instructions !== agent.instructions ||
            previous.description !== agent.description ||
            !isDeepStrictEqual(previous.providers, agent.providers))
        )
          report.errors.push(
            `Canonical definition ${agent.name} differs from native files. Reconcile manually; import never overwrites definitions.`
          );
        if (!previous) definitions.push(agent);
      }
    } else definitions = discovered.agents;
  }
  if (!definitions.length && (action === "switch" || action === "sync"))
    definitions = agentRoles
      .filter((role) => role.default)
      .map((role) => ({
        name: role.id,
        description: role.description,
        instructions: role.instructions,
        providers: {},
        sources: ["RepoPilot built-in role catalog"]
      }));
  if (!definitions.length)
    report.errors.push(
      "No agent definitions found. Run repilot agents switch <target> to generate defaults."
    );
  definitions.sort((a, b) => a.name.localeCompare(b.name));
  report.agents = definitions.map((agent) => agent.name);
  const outputTargets: AgentTarget[] =
    action === "switch"
      ? [options.target === "antigravity" ? "antigravity" : "codex"]
      : options.target && options.target !== "all"
        ? [options.target]
        : [...targets];
  for (const agent of definitions) {
    for (const target of targets) {
      if (agent.providers[target])
        report.errors.push(
          ...adapters[target].validate(agent).map((error) => `${agent.name}/${target}: ${error}`)
        );
    }
    if (action !== "import" && action !== "status") {
      for (const target of outputTargets) {
        const result = compatibility(agent, target);
        report.errors.push(...result.errors.map((error) => `${agent.name}/${target}: ${error}`));
        report.warnings.push(
          ...result.warnings.map((warning) => `${agent.name}/${target}: ${warning}`)
        );
      }
    }
  }
  const parent = await read(root, ".codex/config.toml");
  if (parent !== null) {
    const settings = TOML.parse(parent);
    const sensitive = Object.keys(settings).filter(
      (key) => !["agents", "model", "model_reasoning_effort"].includes(key)
    );
    if (
      sensitive.length &&
      outputTargets.includes("antigravity") &&
      definitions.some((agent) => !agent.providers.antigravity) &&
      action !== "status" &&
      action !== "import"
    )
      report.errors.push(
        `Codex parent settings cannot be translated automatically: ${sensitive.join(", ")}. Review and configure explicit Antigravity settings for each definition.`
      );
    if (settings.agents)
      report.warnings.push(
        "Codex parent agent settings remain unchanged; host concurrency is not translated."
      );
  }
  for (const [relative, expected] of Object.entries(state.generated)) {
    const actual = await read(root, relative);
    if (actual === null || hash(actual) !== expected)
      report.errors.push(
        `Managed native file changed or missing: ${relative}. Restore it or reconcile canonical definitions before generating.`
      );
  }
  if (action === "status" || action === "validate") {
    for (const agent of definitions)
      for (const target of outputTargets) {
        const relative =
          agent.sources.find((source) =>
            source.startsWith(target === "codex" ? ".codex/agents/" : ".agents/agents/")
          ) ?? adapters[target].outputPath(agent);
        const actual = await read(root, relative);
        if (actual === null) report.warnings.push(`Not installed: ${relative}`);
        else {
          const expected = adapters[target].parse(adapters[target].serialize(agent));
          const parsed = adapters[target].parse(actual);
          if (!isDeepStrictEqual(parsed, expected))
            report.errors.push(
              `Native configuration differs from canonical definition: ${relative}`
            );
        }
      }
    return report;
  }
  async function propose(relative: string, after: string, managed = false) {
    const before = await read(root, relative);
    if (before === after) return;
    if (managed && before !== null && state.generated[relative] !== hash(before)) {
      // Import existing definitions without reformatting or claiming ownership of unrelated files.
      const target = relative.startsWith(".codex") ? "codex" : "antigravity";
      if (isDeepStrictEqual(adapters[target].parse(before), adapters[target].parse(after))) return;
      report.errors.push(`Refusing to overwrite unmanaged or customized file: ${relative}`);
      return;
    }
    report.changes.push({ path: relative, before, after });
  }
  for (const agent of definitions) {
    const { instructions, ...metadata } = agent;
    const relative = `agent-config/definitions/${agent.name}.md`;
    if ((await read(root, relative)) === null)
      await propose(relative, markdown(metadata, instructions));
    if (action === "import") continue;
    for (const target of outputTargets) {
      const relative =
        agent.sources.find((source) =>
          source.startsWith(target === "codex" ? ".codex/agents/" : ".agents/agents/")
        ) ?? adapters[target].outputPath(agent);
      // Paths from source metadata must still be valid native agent paths.
      managedPath.parse(relative);
      if (
        relative !== adapters[target].outputPath(agent) &&
        relative !== `.agents/agents/${agent.name}/agent.md`
      )
        throw new Error(`Source path does not match agent name: ${relative}`);
      const after = adapters[target].serialize(agent);
      adapters[target].parse(after);
      await propose(relative, after, true);
      const change = report.changes.find((change) => change.path === relative);
      if (change) state.generated[relative] = hash(after);
    }
  }
  await propose(statePath, stringify(state));
  if (action === "switch") {
    const before = await read(root, configPath);
    const doc = parseDocument(before ?? stringify(defaultConfig("balanced")));
    doc.setIn(["agents", "target"], outputTargets[0]);
    const after = doc.toString();
    parsePolicyConfig(after);
    await propose(configPath, after);
  }
  if (report.errors.length || options.dryRun) return report;
  await apply(root, report.changes);
  report.applied = true;
  if (action === "switch") report.activeTarget = outputTargets[0]!;
  return report;
}

async function apply(root: string, changes: AgentChange[]) {
  if (!changes.length) return;
  const directory = await safePath(root, "agent-config");
  await mkdir(directory, { recursive: true });
  const lock = await safePath(root, "agent-config/.write-lock");
  try {
    await mkdir(lock);
  } catch {
    throw new Error(
      "Agent configuration is locked. If an earlier process was interrupted, inspect files before removing agent-config/.write-lock."
    );
  }
  const written: AgentChange[] = [];
  let retainJournal = false;
  try {
    // A recovery journal is left behind if the process is terminated mid-write.
    await writeFile(path.join(lock, "recovery.json"), JSON.stringify(changes, null, 2), {
      flag: "wx"
    });
    for (const change of changes)
      if ((await read(root, change.path)) !== change.before)
        throw new Error(`Configuration changed during generation: ${change.path}`);
    for (const change of changes) {
      if ((await read(root, change.path)) !== change.before)
        throw new Error(`Configuration changed during generation: ${change.path}`);
      const target = await safePath(root, change.path);
      await mkdir(path.dirname(target), { recursive: true });
      const staging = path.join(lock, "next");
      await writeFile(staging, change.after, { flag: "wx" });
      await rename(staging, target);
      written.push(change);
    }
  } catch (error) {
    try {
      for (const change of written.reverse()) {
        const target = await safePath(root, change.path);
        if (change.before === null) await rm(target);
        else await writeFile(target, change.before);
      }
    } catch (rollbackError) {
      retainJournal = true;
      throw new Error(
        `Rollback failed; preserve ${lock}/recovery.json for recovery: ${String(rollbackError)}`,
        { cause: error }
      );
    }
    throw error;
  } finally {
    if (!retainJournal) await rm(lock, { recursive: true, force: true });
  }
}
