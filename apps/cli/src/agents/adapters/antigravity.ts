import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import { definitionSchema, type AgentAdapter } from "../types.js";

// Deliberately conservative: only names explicitly documented in Google's subagent schema.
export const knownTools = ["view_file", "grep_search", "replace_file_content", "run_command"];
const settingsSchema = z
  .object({
    model: z.enum(["inherit", "flash", "pro"]).optional(),
    tools: z
      .array(z.enum(["view_file", "grep_search", "replace_file_content", "run_command"]))
      .optional(),
    mainAgent: z.boolean().optional(),
    subagent: z.boolean().optional(),
    commandExecutionPolicy: z.enum(["off", "auto", "eager", "sandbox"]).optional(),
    mcpServers: z.array(z.record(z.string(), z.unknown())).optional(),
    skills: z.array(z.string()).optional(),
    plugins: z.array(z.string()).optional()
  })
  .passthrough();

export function parseMarkdown(content: string): {
  metadata: Record<string, unknown>;
  body: string;
} {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") throw new Error("Expected YAML frontmatter");
  const end = lines.indexOf("---", 1);
  if (end < 0) throw new Error("Unclosed YAML frontmatter");
  const doc = parseDocument(lines.slice(1, end).join("\n"), { uniqueKeys: true });
  if (doc.errors.length) throw new Error(doc.errors.map((error) => error.message).join("; "));
  const metadata: unknown = doc.toJS({ maxAliasCount: 0 });
  return {
    metadata: z.record(z.string(), z.unknown()).parse(metadata),
    body: lines.slice(end + 1).join("\n")
  };
}
export function markdown(metadata: Record<string, unknown>, body: string): string {
  return `---\n${stringify(metadata, { lineWidth: 0 })}---\n${body}`;
}
export const antigravityAdapter: AgentAdapter = {
  target: "antigravity",
  parse(content) {
    const {
      metadata: { name, description, ...settings },
      body
    } = parseMarkdown(content);
    return definitionSchema.parse({
      name,
      description,
      instructions: body,
      providers: { antigravity: settings }
    });
  },
  serialize(agent) {
    // No model equivalence is guessed. New conversions are read-only until configured.
    const settings = agent.providers.antigravity ?? {
      model: "inherit",
      mainAgent: false,
      subagent: true,
      tools: ["view_file", "grep_search"],
      commandExecutionPolicy: "off"
    };
    return markdown(
      { ...settings, name: agent.name, description: agent.description },
      agent.instructions
    );
  },
  outputPath: (agent) => `.agents/agents/${agent.name}.md`,
  validate(agent) {
    const result = settingsSchema.safeParse(agent.providers.antigravity ?? {});
    return result.success
      ? []
      : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  }
};
