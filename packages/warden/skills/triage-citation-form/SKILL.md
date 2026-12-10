---
name: triage-citation-form
description: How to write a "citation" evidence item in a triage result so that it resolves in the repository snapshot. It helps when a triage result will cite a file of the snapshot.
---

# Citation form for triage evidence

A triage evidence item of kind "citation" names a file of the repository snapshot that is under `./repo`.

- Give the path from the repository root, as the `glob` tool lists it under `./repo`. Write no leading `./` and no leading `repo/`.
- Add a line, or a line range, after the path when it matters: `path:line` or `path:from-to`.
- Every cited path must exist in the snapshot. A path that does not exist rejects the whole result.
- Lines start at 1. A cited line past the end of the file rejects the whole result.
- A path that appears only in the issue text, for example in the reporter's own project, is not in the snapshot. Record it as a "reporter-claim" or an "observation", not as a citation.
- A detail that names no path is not a citation.
