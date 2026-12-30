# AILIS Agent Engineering Rules

These rules are hard constraints for Agent and Harness development in this repository.

1. The model is the semantic decision-maker. Do not use text matching, regular expressions, task-type branches, or fallback rewrites to replace or steer a valid model decision. Runtime code may validate a strict schema and return an error, but it must not invent or rewrite the model's task.
2. Context management is the primary engineering problem. The main AILIS is one agent owning conversation, tool execution, and its final reply through one durable Session context. Personality is configuration, not a separate Persona model or TaskAgent handoff/rewrite stage. Keep user preferences, visible conversation, active-task state, evidence, and tool outputs in explicit data lanes within that context. Compact by budget while preserving goals, constraints, unresolved state, evidence refs, and output refs. Legacy split-agent stores are migration sources, not parallel writers for new main-agent turns.
3. The Harness is an operating system for the model, not a cage around it. Focus deterministic code on context assembly, lifecycle state, permissions, budgets, MCP reliability, tool contracts, durable references, and observability. Let the model decide what a request means, whether evidence is sufficient, and what action to take next.

Allowed deterministic guards include schema validation, permission enforcement, timeout/cost safety limits, lifecycle status recording, and lossless reference preservation. They must report observations back to the model instead of substituting their own semantic plan.

## Local command execution (non-negotiable)

AILIS owns desktop and AILIS benchmark shell execution. Keep exec_command and
write_stdin on the local AILIS runtime (system shell and node-pty). Do not
install, bundle, locate, launch, or silently fall back to Codex CLI/exec-server
for AILIS, including in clean installs, CI setup, or evaluation preflights.
Keep ChatGPT OAuth, HTTP model calls and tool schemas separate from the CLI.
Independent comparison runners and frozen historical evidence are not product
dependencies. Do not change them to make AILIS pass. Run
`node scripts/local-executor-policy.cjs` before handoff. Never bypass the
source, archive or cold-profile checks to resolve a missing dependency.

## Official Benchmark Execution

The ten-task comparison in `docs/tool-regression-10.md` is optional, not a
prerequisite for merging or releasing. Run that suite only when requested.

For new Terminal-Bench evaluations, use the unmodified official Harbor CLI,
environment backend, scheduler, task definitions, verifier and result files.
Codex must use Harbor's built-in `codex` adapter and installer. AILIS may use
only a minimal installed-agent extension to install/start its frozen runtime
and report usage. See `evals/terminal-bench-4.0/official/README.md`.
Do not reuse custom controllers, offline Codex installer substitutions,
StaticOfflineDocker, sidecar replay, or custom model proxy relays from historical
jobs. If the official backend rejects the host, report the prerequisite failure;
do not bypass it. Keep old runs unchanged and separate from the new profile.
