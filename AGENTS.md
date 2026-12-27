# Rallysim – notes for all coding agents

The project's commands, rules and tips are in [CLAUDE.md](CLAUDE.md), which also loads this file.

## Tests

- A cosmetic change (paints, rims, decor, menus, texts, pictures, docs) does not need every stage driven: skip `npm run test:stages`
  and run `npm run test:physics:core` in place of `npm run test:physics`. The other tests CLAUDE.md asks for still apply.
