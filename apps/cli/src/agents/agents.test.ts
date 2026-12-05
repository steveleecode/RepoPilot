import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../index.js";
import { adapters } from "./registry.js";
import { chooseTarget } from "./command.js";
import { manageAgents, selectedAgentTarget } from "./manager.js";
import { markdown, parseMarkdown } from "./adapters/antigravity.js";
import { defaultConfig, parsePolicyConfig, setPolicyValue } from "@repopilot/policy";
import { stringify } from "yaml";
const roots: string[] = [];
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "repopilot-agents-"));
  roots.push(root);
  return root;
}
async function put(root: string, relative: string, value: string) {
  await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
  await writeFile(path.join(root, relative), value);
}
const source =
  'name = "reviewer"\ndescription = "Reviews code"\nmodel_reasoning_effort = "high"\ndeveloper_instructions = """\nReview safely.\nDo not edit files.\n"""\n';
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const cli = (root: string, ...args: string[]) =>
  runCli(["node", "repilot", "agents", ...args, "--json"], root);
describe("agent configuration manager", () => {
  it("previews then switches without changing the Codex source, and switches back", async () => {
    const root = await fixture();
    await put(root, ".codex/agents/reviewer.toml", source);
    const dry = await cli(root, "switch", "antigravity", "--dry-run");
    expect(dry.exitCode).toBe(0);
    expect(await readdir(root)).toEqual([".codex"]);
    const result = await cli(root, "switch", "antigravity");
    expect(result.exitCode, result.output).toBe(0);
    expect(await selectedAgentTarget(root)).toBe("antigravity");
    const converted = adapters.antigravity.parse(
      await readFile(path.join(root, ".agents/agents/reviewer.md"), "utf8")
    );
    expect(converted.instructions).toBe(adapters.codex.parse(source).instructions);
    expect(converted.providers.antigravity).toMatchObject({
      model: "inherit",
      tools: ["view_file", "grep_search"],
      commandExecutionPolicy: "off"
    });
    expect(await readFile(path.join(root, ".codex/agents/reviewer.toml"), "utf8")).toBe(source);
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(0);
    const again = await manageAgents(root, "switch", { target: "antigravity", dryRun: true });
    expect(again.changes).toEqual([]);
    expect((await cli(root, "switch", "codex")).exitCode).toBe(0);
    expect(await selectedAgentTarget(root)).toBe("codex");
    expect(await readFile(path.join(root, ".codex/agents/reviewer.toml"), "utf8")).toBe(source);
    expect((await cli(root, "validate")).exitCode).toBe(0);
  });
  it("imports nested Antigravity definitions and preserves all metadata", async () => {
    const root = await fixture();
    const native = markdown(
      {
        name: "reviewer",
        description: "Reviews code",
        model: "pro",
        tools: ["view_file"],
        commandExecutionPolicy: "off",
        customField: { value: 1 }
      },
      "Exact instructions\n"
    );
    await put(root, ".agents/agents/reviewer/agent.md", native);
    expect((await cli(root, "import")).exitCode).toBe(0);
    const canonical = parseMarkdown(
      await readFile(path.join(root, "agent-config/definitions/reviewer.md"), "utf8")
    );
    expect(canonical.metadata.providers).toMatchObject({
      antigravity: { customField: { value: 1 } }
    });
    const blocked = await cli(root, "switch", "codex");
    expect(blocked.exitCode).toBe(4);
    expect(blocked.output).toContain("Cannot safely translate");
    const providers = canonical.metadata.providers as Record<string, unknown>;
    providers.codex = { sandbox_mode: "read-only" };
    await put(
      root,
      "agent-config/definitions/reviewer.md",
      markdown({ ...canonical.metadata, providers }, canonical.body)
    );
    const result = await cli(root, "switch", "codex");
    expect(result.exitCode, result.output).toBe(0);
    expect(
      adapters.codex.parse(await readFile(path.join(root, ".codex/agents/reviewer.toml"), "utf8"))
        .providers.codex
    ).toEqual({ sandbox_mode: "read-only" });
    expect(await readFile(path.join(root, ".agents/agents/reviewer/agent.md"), "utf8")).toBe(
      native
    );
  });
  it("blocks explicit source security and parent permission settings", async () => {
    const root = await fixture();
    await put(root, ".codex/agents/reviewer.toml", source + 'sandbox_mode = "read-only"\n');
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(4);
    expect(await readdir(root)).toEqual([".codex"]);
    await put(root, ".codex/agents/reviewer.toml", source);
    await put(root, ".codex/config.toml", 'approval_policy = "never"\n');
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(4);
    expect(await readdir(root)).toEqual([".codex"]);
  });
  it("blocks changed generated files and conflicting unmanaged destinations", async () => {
    const root = await fixture();
    await put(root, ".codex/agents/reviewer.toml", source);
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(0);
    const dest = path.join(root, ".agents/agents/reviewer.md");
    const custom = (await readFile(dest, "utf8")) + "Custom edit\n";
    await writeFile(dest, custom);
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(4);
    expect(await readFile(dest, "utf8")).toBe(custom);
    expect((await cli(root, "status")).exitCode).toBe(4);
  });
  it("syncs defaults without selecting a target and setup honors a saved target", async () => {
    const root = await fixture();
    expect((await cli(root, "sync", "--target", "all")).exitCode).toBe(0);
    expect(await selectedAgentTarget(root)).toBeUndefined();
    expect(await readdir(path.join(root, ".codex/agents"))).toContain("developer.toml");
    expect(await readdir(path.join(root, ".agents/agents"))).toContain("developer.md");
    expect((await cli(root, "switch", "antigravity")).exitCode).toBe(0);
    const result = await runCli(["node", "repilot", "setup", "--json"], root);
    expect(result.exitCode, result.output).toBe(0);
    expect(result.output).toContain('"activeTarget": "antigravity"');
    const capabilities = await runCli(["node", "repilot", "capabilities"], root);
    expect(JSON.parse(capabilities.output)).toMatchObject({ integration: "antigravity" });
    expect((await runCli(["node", "repilot", "config", "setup", "--json"], root)).exitCode).toBe(0);
  });
  it("updates canonical instructions and regenerates only unchanged managed files", async () => {
    const root = await fixture();
    expect((await cli(root, "sync")).exitCode).toBe(0);
    const relative = "agent-config/definitions/developer.md";
    const definition = parseMarkdown(await readFile(path.join(root, relative), "utf8"));
    await put(root, relative, markdown(definition.metadata, "New instructions\n"));
    expect((await cli(root, "sync")).exitCode).toBe(0);
    expect(
      adapters.codex.parse(await readFile(path.join(root, ".codex/agents/developer.toml"), "utf8"))
        .instructions
    ).toBe("New instructions\n");
    expect((await cli(root, "validate")).exitCode).toBe(0);
  });
  it("preserves policy and comments when persisting a target", async () => {
    const root = await fixture();
    const policy = defaultConfig("safe");
    await put(root, ".repopilot/config.yaml", "# My policy\n" + stringify(policy));
    expect((await cli(root, "switch", "codex")).exitCode).toBe(0);
    const content = await readFile(path.join(root, ".repopilot/config.yaml"), "utf8");
    expect(content).toContain("# My policy");
    const parsed = parsePolicyConfig(content);
    expect(parsed.execution).toEqual(policy.execution);
    expect(parsed.agents).toEqual({ target: "codex" });
    expect(setPolicyValue(parsed, "execution.autonomy", "balanced").agents).toEqual({
      target: "codex"
    });
  });
  it("rejects malformed TOML, duplicate definitions, and invalid tools without writes", async () => {
    const root = await fixture();
    await put(root, ".codex/agents/reviewer.toml", "not toml");
    expect((await cli(root, "import")).exitCode).not.toBe(0);
    await put(root, ".codex/agents/reviewer.toml", source);
    await put(
      root,
      ".agents/agents/reviewer.md",
      markdown({ name: "reviewer", description: "Different", tools: ["typo_tool"] }, "Review")
    );
    expect((await cli(root, "import")).exitCode).not.toBe(0);
    await put(
      root,
      ".agents/agents/reviewer.md",
      markdown({ name: "reviewer", description: "Different", tools: ["view_file"] }, "Review")
    );
    expect((await cli(root, "import")).output).toContain("Conflicting definitions");
    expect(await readdir(root)).toEqual([".agents", ".codex"]);
  });
  it("refuses symlinked sources and destinations", async () => {
    const root = await fixture();
    const outside = await fixture();
    await mkdir(path.join(root, ".agents"));
    await symlink(outside, path.join(root, ".agents/agents"));
    expect((await cli(root, "switch", "antigravity")).exitCode).not.toBe(0);
    expect(await readdir(outside)).toEqual([]);
  });
  it("requires an explicit target for JSON and noninteractive switching", async () => {
    const root = await fixture();
    expect((await cli(root, "switch")).exitCode).toBe(2);
    expect((await cli(root, "switch", "wrong")).exitCode).toBe(2);
    expect((await cli(root, "status", "--target", "codex")).exitCode).toBe(2);
    expect(await readdir(root)).toEqual([]);
  });
  it("offers interactive selection and defaults to a preview", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    output.on("data", (chunk: Buffer) => {
      const value = chunk.toString();
      if (value.includes("Target [1/2/3]:")) setImmediate(() => input.write("2\n"));
      if (value.includes("Preview changes only?")) setImmediate(() => input.write("\n"));
    });
    expect(await chooseTarget(input, output)).toEqual({ target: "antigravity", dryRun: true });
  });
  it("leaves files untouched when a lock records an interrupted migration", async () => {
    const root = await fixture();
    await put(root, "agent-config/.write-lock/recovery.json", "[]");
    const result = await cli(root, "switch", "codex");
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain("locked");
    await expect(readFile(path.join(root, ".codex/agents/developer.toml"))).rejects.toThrow();
    expect(await readFile(path.join(root, "agent-config/.write-lock/recovery.json"), "utf8")).toBe(
      "[]"
    );
  });
  it("routes explicit Antigravity setup and doctor through native configuration validation", async () => {
    const root = await fixture();
    const setup = await runCli(
      ["node", "repilot", "setup", "--integration", "antigravity", "--json"],
      root
    );
    expect(setup.exitCode, setup.output).toBe(0);
    const doctor = await runCli(
      ["node", "repilot", "doctor", "--integration", "antigravity", "--json"],
      root
    );
    expect((JSON.parse(doctor.output) as { checks: unknown[] }).checks).toContainEqual(
      expect.objectContaining({ label: "Antigravity agents", ok: true })
    );
    await rm(path.join(root, ".agents/agents/developer.md"));
    const broken = await runCli(
      ["node", "repilot", "doctor", "--integration", "antigravity", "--json"],
      root
    );
    expect(broken.exitCode).not.toBe(0);
  });
});
