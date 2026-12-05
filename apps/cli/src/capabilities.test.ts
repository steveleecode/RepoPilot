import { mkdir, mkdtemp, readFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkIntegration, installIntegration } from "./capabilities.js";
import { runCli } from "./index.js";

const roots: string[] = [];
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "repopilot-capabilities-"));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("agent capability protocol", () => {
  it("discovers installed capabilities without providers or repository setup", async () => {
    const root = await fixture();
    const result = await runCli(
      ["node", "repopilot", "capabilities", "--integration", "claude"],
      root
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.output)).toMatchObject({
      schemaVersion: 1,
      integration: "claude",
      capabilities: { agentExecution: true, parallelExecution: false }
    });
    expect(
      (JSON.parse(result.output) as { availableRoles: unknown[] }).availableRoles
    ).toContainEqual(expect.objectContaining({ id: "accessibility" }));
  });
  it.each(["codex", "claude", "cursor"] as const)(
    "installs and validates %s through the CLI",
    async (integration) => {
      const root = await fixture();
      const result = await runCli(
        ["node", "repopilot", "setup", "--integration", integration, "--json"],
        root
      );
      expect(result.exitCode).toBe(0);
      const discovery = await runCli(
        ["node", "repopilot", "capabilities", "--integration", integration],
        root
      );
      const version = (JSON.parse(discovery.output) as { repopilotVersion: string })
        .repopilotVersion;
      expect((await checkIntegration(root, version, integration)).every((check) => check.ok)).toBe(
        true
      );
      expect(
        (await checkIntegration(root, "outdated", integration)).some((check) => !check.ok)
      ).toBe(true);
      const doctor = await runCli(
        ["node", "repopilot", "doctor", "--integration", integration, "--json"],
        root
      );
      expect((JSON.parse(doctor.output) as { checks: unknown[] }).checks).toContainEqual(
        expect.objectContaining({ label: `.repopilot/capabilities/${integration}.json`, ok: true })
      );
    }
  );
  it.each(["codex", "claude"] as const)(
    "maintains and checks the %s skill",
    async (integration) => {
      const root = await fixture();
      const relative = `${integration === "codex" ? ".agents" : ".claude"}/skills/repopilot/SKILL.md`;
      const skill = path.join(root, relative);
      const files = await installIntegration(root, "1", integration);
      expect(files).toContain(relative);
      const original = await readFile(skill, "utf8");
      await installIntegration(root, "2", integration);
      expect(await readFile(skill, "utf8")).toBe(original);
      await writeFile(skill, original + "\nMy custom instructions\n");
      expect(await checkIntegration(root, "2", integration)).toContainEqual(
        expect.objectContaining({ label: relative, ok: false })
      );
      await expect(installIntegration(root, "3", integration)).rejects.toThrow("custom content");
      expect(await readFile(skill, "utf8")).toBe(original + "\nMy custom instructions\n");
      await rm(skill);
      expect(await checkIntegration(root, "2", integration)).toContainEqual(
        expect.objectContaining({ label: relative, ok: false })
      );
      await installIntegration(root, "3", integration);
      expect(await checkIntegration(root, "3", integration)).toContainEqual(
        expect.objectContaining({ label: relative, ok: true })
      );
    }
  );
  it("refuses a symlinked Codex skills directory before writing guidance", async () => {
    const root = await fixture();
    const outside = await fixture();
    await mkdir(path.join(root, ".agents"));
    await symlink(outside, path.join(root, ".agents/skills"));
    await expect(installIntegration(root, "1", "codex")).rejects.toThrow("symlink");
    await expect(readFile(path.join(root, "AGENTS.md"))).rejects.toThrow();
    await expect(readFile(path.join(outside, "repopilot/SKILL.md"))).rejects.toThrow();
  });
  it("preserves surrounding instructions and is idempotent", async () => {
    const root = await fixture();
    await writeFile(path.join(root, "AGENTS.md"), "# My rules\nNever delete data.\n");
    await installIntegration(root, "1", "codex");
    await writeFile(
      path.join(root, "AGENTS.md"),
      (await readFile(path.join(root, "AGENTS.md"), "utf8")) + "\nUser footer\n"
    );
    await installIntegration(root, "2", "codex");
    const first = await readFile(path.join(root, "AGENTS.md"), "utf8");
    await installIntegration(root, "2", "codex");
    expect(await readFile(path.join(root, "AGENTS.md"), "utf8")).toBe(first);
    expect(first.startsWith("# My rules\nNever delete data.\n")).toBe(true);
    expect(first.endsWith("\nUser footer\n")).toBe(true);
  });
  it("refuses malformed sections and symlink destinations without changing user files", async () => {
    const root = await fixture();
    const guide = path.join(root, "AGENTS.md");
    const malformed = "My rules\n<!-- repopilot:capabilities:start -->";
    await writeFile(guide, malformed);
    await expect(installIntegration(root, "1", "codex")).rejects.toThrow("Malformed");
    expect(await readFile(guide, "utf8")).toBe(malformed);
    await rm(guide);
    const outside = await fixture();
    await symlink(outside, path.join(root, ".repopilot"));
    await expect(installIntegration(root, "1", "codex")).rejects.toThrow("symlink");
    expect((await checkIntegration(root, "1", "codex")).every((check) => !check.ok)).toBe(true);
  });
  it("rejects unknown integrations before writing", async () => {
    const root = await fixture();
    const result = await runCli(["node", "repopilot", "setup", "--integration", "unknown"], root);
    expect(result.exitCode).not.toBe(0);
    await expect(readFile(path.join(root, "AGENTS.md"))).rejects.toThrow();
  });
});
