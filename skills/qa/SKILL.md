---
name: qa
description: Use for AQE independent QA, locking expected results before implementation, diagnosing green tests with wrong business data, or verifying signed QA verdicts.
---

1. Before reading the solution, derive each expected field from a versioned, independently owned requirement. Mark unresolved conflicts BLOCKED and retain uncovered requirements.
2. Follow [case design and offline review](references/case-design.md) for registration, receipt matching, retries and approval. Keep a separate attempt for each run. Only execute a check independently authorized for this workspace and target.
3. Report observed discrepancies, coverage gaps and signature status separately. Only report the official verdict from the final reviewed dossier. Never sign for a human or treat QA as permission to commit.
