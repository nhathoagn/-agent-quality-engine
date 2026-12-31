# Select the profile before reading a playbook

From the authorized project root, run `node <absolute-cli.mjs> profile RELATIVE_FILE` on an existing local file. Require JSON `status: ready` and the expected `profile`; a successful CLI exit alone is not evidence. `blocked` means resolve scope, source or configuration first. `unsupported` means use project rules, not a nearby framework. Do not send source, absolute paths or plans as evidence.

| Profile | Evidence | Next step |
| --- | --- | --- |
| go | `.go`, nearest valid `go.mod` and workspace membership inside the root | `go-profile FILE`, [Go](../../../profiles/golang/engineering.md) and only affected topics |
| laravel | Application PHP, nearest Composer dependency and Laravel layout | `laravel-profile FILE`, [Laravel](../../../profiles/laravel/engineering.md). A controller identifies the application but is not a test. Inspect `status`, `reason` and `commands` before considering an isolated check. |
| react | UI source and nearest package declaring React without NestJS core/common. In mixed scope plain JS/TS also needs a UI directory. | Use repository UI rules; browser work requires a separate authorized scope. No backend playbook. |

Routing intersects detected files with the registered profile. Register `fullstack` for UI plus one backend. Split Go and Laravel into separate runs. New files alone do not prove a framework: include an authorized existing source in the same scope. Wording changes do not load specialist context. Re-register after changing dependencies, scope or host. No Spring, NestJS or .NET profile; do not infer support from file names or a parent application. Never replace a blocked check with a project bootstrap, broad test suite or unreviewed command.
