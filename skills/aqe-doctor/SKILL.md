---
name: aqe-doctor
description: Diagnose the local Agent Quality Engine installation and distinguish available CLI versions from verified host capabilities.
---

Run `node cli.mjs doctor` from the installed Agent Quality Engine root, not the target repository. Report missing executables separately from missing hooks. A version does not prove installation, authorization, successful tool execution or guard enforcement. Do not start a model session or enable collection. Use the local procedure in ../../tasks/host-matrix.md for an explicitly requested probe.
