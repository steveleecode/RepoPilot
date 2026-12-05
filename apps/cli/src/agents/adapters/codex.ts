import * as TOML from "@iarna/toml";
import { definitionSchema, type AgentAdapter } from "../types.js";

export const codexAdapter: AgentAdapter = {
  target: "codex",
  parse(content) {
    const { name, description, developer_instructions, ...settings } = TOML.parse(content);
    return definitionSchema.parse({
      name,
      description,
      instructions: developer_instructions,
      providers: { codex: settings }
    });
  },
  serialize(agent) {
    return TOML.stringify({
      ...agent.providers.codex,
      name: agent.name,
      description: agent.description,
      developer_instructions: agent.instructions
    });
  },
  outputPath: (agent) => `.codex/agents/${agent.name}.toml`,
  validate(agent) {
    const settings = agent.providers.codex ?? {};
    const errors: string[] = [];
    for (const field of ["model", "model_reasoning_effort", "sandbox_mode", "approval_policy"])
      if (settings[field] !== undefined && typeof settings[field] !== "string")
        errors.push(`${field} must be a string`);
    // Other keys survive in the canonical provider settings and native round-trip.
    return errors;
  }
};
