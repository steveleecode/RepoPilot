import { antigravityAdapter } from "./adapters/antigravity.js";
import { codexAdapter } from "./adapters/codex.js";
import type { AgentAdapter, AgentDefinition, AgentTarget } from "./types.js";
export const adapters: Record<AgentTarget, AgentAdapter> = {
  codex: codexAdapter,
  antigravity: antigravityAdapter
};

export function compatibility(
  agent: AgentDefinition,
  target: AgentTarget
): { errors: string[]; warnings: string[] } {
  const source = target === "codex" ? "antigravity" : "codex";
  const settings = agent.providers[source];
  const errors = adapters[target].validate(agent);
  const warnings: string[] = [];
  if (settings && !agent.providers[target]) {
    const portable = source === "codex" ? ["model", "model_reasoning_effort"] : ["model"];
    const restricted = Object.keys(settings).filter((key) => !portable.includes(key));
    if (restricted.length)
      errors.push(
        `Cannot safely translate ${source} settings: ${restricted.join(", ")}. Add explicit providers.${target} settings in the canonical definition after reviewing restrictions.`
      );
    if (Object.keys(settings).some((key) => portable.includes(key)))
      warnings.push(
        `${source} model/reasoning settings retained only for ${source}; ${target} uses its inherited model.`
      );
  }
  if (target === "antigravity" && !agent.providers.antigravity)
    warnings.push(
      "New Antigravity configuration is read-only (view_file, grep_search; shell off). Review canonical settings to enable implementation tools."
    );
  return { errors, warnings };
}
