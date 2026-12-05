import { z } from "zod";

export const targets = ["codex", "antigravity"] as const;
export type AgentTarget = (typeof targets)[number];
export const targetSchema = z.enum(targets);
export const nameSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const definitionSchema = z
  .object({
    name: nameSchema,
    description: z.string().min(1),
    instructions: z.string().min(1),
    providers: z
      .object({
        codex: z.record(z.string(), z.unknown()).optional(),
        antigravity: z.record(z.string(), z.unknown()).optional()
      })
      .strict()
      .default({}),
    sources: z.array(z.string()).default([])
  })
  .strict();
export type AgentDefinition = z.infer<typeof definitionSchema>;
export interface AgentAdapter {
  target: AgentTarget;
  parse(content: string): AgentDefinition;
  serialize(agent: AgentDefinition): string;
  outputPath(agent: AgentDefinition): string;
  validate(agent: AgentDefinition): string[];
}
