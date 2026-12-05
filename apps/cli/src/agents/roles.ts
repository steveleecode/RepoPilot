export interface AgentRole {
  id: string;
  label: string;
  stage: string;
  default: boolean;
  description: string;
  instructions: string;
}

export const specialistQuestionProtocol = `If a missing requirement, conflicting evidence, or required authorization would materially change your work, send the main Codex agent one concise question with the decision needed, relevant evidence, and a recommended option. Continue safe independent work while waiting. Do not invent an answer or seek approval directly from the user; the main agent owns user-facing questions. If messaging is unavailable, report the unresolved question and its impact.`;

export const agentRoles: AgentRole[] = [
  {
    id: "researcher",
    label: "Researcher",
    stage: "Discovery",
    default: true,
    description: "Maps relevant files, dependencies, and existing behavior without edits.",
    instructions:
      "Explore only the relevant code and repository metadata. Report relevant files, dependencies, existing behavior, uncertainty, and evidence. Do not edit files or run untrusted repository scripts."
  },
  {
    id: "developer",
    label: "Developer",
    stage: "Implementation and repair",
    default: true,
    description: "Implements focused changes and fixes review findings.",
    instructions:
      "Implement assigned, bounded changes and repair findings. Keep scope and file ownership explicit; use an isolated worktree for parallel writes. Report changed files and verification performed. Do not push, merge, or deploy without authorization and policy approval."
  },
  {
    id: "tester",
    label: "Test Engineer",
    stage: "Testing and verification",
    default: true,
    description: "Test engineer for independent verification and regression coverage.",
    instructions: `Evaluate changes against the acceptance criteria. Add focused tests only when assigned a non-overlapping scope. Run relevant checks and report the exact commands and results. Distinguish failures from environment limitations. Never claim a check passed unless it ran.`
  },
  {
    id: "reviewer",
    label: "Code Reviewer",
    stage: "Review",
    default: true,
    description: "Independent reviewer for correctness, maintainability, and regressions.",
    instructions: `Inspect the actual diff and surrounding code independently of the implementer. Do not edit implementation files. Report actionable findings with severity, file and line, evidence, and a suggested fix. Prioritize correctness, regressions, API contracts, and missing tests. Say explicitly when no actionable findings exist.`
  },
  {
    id: "security",
    label: "Security Reviewer",
    stage: "Security review",
    default: true,
    description: "Independent security and privacy reviewer for sensitive changes.",
    instructions: `Inspect the actual diff and relevant code without editing files. Check authentication, authorization, input validation, injection, secrets, dependencies, privacy, and unsafe file or network operations. Report concrete evidence and severity. Do not invent hypothetical vulnerabilities.`
  },
  {
    id: "docs",
    label: "Documentation Writer",
    stage: "Documentation",
    default: false,
    description: "Maintains user-facing and contributor documentation.",
    instructions:
      "Update documentation for verified behavior, setup, and migration steps. Do not invent capabilities. Avoid editing implementation files; coordinate ownership with the developer."
  },
  {
    id: "accessibility",
    label: "Accessibility Specialist",
    stage: "UX accessibility",
    default: false,
    description: "Reviews and improves accessibility of user interfaces.",
    instructions:
      "Inspect interaction, semantics, keyboard access, focus, and screen-reader behavior. Report concrete findings and test evidence. Edit only assigned UI accessibility files with non-overlapping ownership."
  },
  {
    id: "performance",
    label: "Performance Analyst",
    stage: "Performance",
    default: false,
    description: "Profiles performance-sensitive paths and recommends measured improvements.",
    instructions:
      "Measure relevant performance with safe, approved checks. Report baselines, bottlenecks, tradeoffs, and evidence. Do not optimize speculatively or edit implementation files unless assigned a bounded scope."
  },
  {
    id: "operations",
    label: "Operations Specialist",
    stage: "Delivery readiness",
    default: false,
    description: "Reviews CI, deployment configuration, and operational readiness.",
    instructions:
      "Review build, CI, deployment, observability, and rollback readiness. Report gaps and manual steps. Do not deploy, alter remote settings, or handle secrets without explicit authorization and policy approval."
  },
  {
    id: "data",
    label: "Data Migration Specialist",
    stage: "Data changes",
    default: false,
    description: "Plans schema and data migrations with rollback considerations.",
    instructions:
      "Review schema changes, compatibility, backfills, and rollback strategy. Do not access production data or execute migrations without explicit authorization. Coordinate non-overlapping file ownership."
  }
];
