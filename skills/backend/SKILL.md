---
name: backend
description: Use for AQE Go or Laravel backend work, selecting the owning application in a mixed repository, tracing HTTP and data access, and planning isolated checks.
---

Follow [framework selection](references/profiles.md) first. For Laravel use only the [Laravel playbook](../../profiles/laravel/engineering.md) and independent QA when needed. Never boot a project or run database fixtures to infer compatibility. Stop on blocked or unsupported detection.

## Go

1. Start from the authorized `.go` file. Follow [module and package selection](../../profiles/golang/engineering.md). Stop if selection is blocked. Identify the call path, effective configuration and package directory before proposing checks.
2. For endpoints, follow [HTTP](../../profiles/golang/http.md) and the independent [QA contract](../qa/references/api-contract.md). For context, workers, timers or shared state use [concurrency](../../profiles/golang/concurrency.md). For repositories or transactions use [data access](../../profiles/golang/data-access.md).
3. Inspect the package and dependencies for side effects. A command plan is not permission. Run only separately authorized checks in the selected package, with no network, installs or data changes. If isolation or a required capability is missing, report the gap.
4. Report the path traced, checks actually run, mapped cases, observed discrepancies and unverified branches separately. All hosts use the same Go profile. Only [independent QA](../qa/SKILL.md) can establish an official verdict.

`node cli.mjs go-profile FILE` plans checks without executing them. `node cli.mjs go-results` reads a JSON object on stdin (up to 1 MiB) with `lines` containing the Go JSONL string and `mappings` containing entries like `{"id":"F02","package":"example.invalid/aqe/filter","test":"TestFilter/F02"}`. Keep raw output in memory only; never use the CLI exit code as a product verdict.
