# Editable desktop periphery (1.8)

The TypeScript layer introduced in 1.7 remains independent of the V3 model connection and R12 renderer. The ordinary desktop startup (including the packaged app) mounts a per-user TypeScript application on top of the existing product documents. There is no special trial switch and no bundled demo. Headless Agent/world-service entry points do not start this UI host.

For a working example of a pet-only interaction, see [Starlight](../examples/starlight.md).

| Owner | Source |
| --- | --- |
| First-launch seed, independent service document, document attachment | `electron/periphery/host.cjs` |
| Revision staging, activation, cleanup, watcher | `electron/periphery/runtime.cts` (generated runtime: `runtime.cjs`) |
| Worker that compiles local dependencies | `electron/periphery/compiler.cjs` |
| Factory template and instructions | `outer/application/` in source, `resources/periphery-factory` when installed |
| User-owned source after startup | `<Electron userData>/workspace/outer/application/` |

Read the [editable source contract](../../outer/application/README.md) before changing the periphery. The installed Agent's existing workspace already contains this path. Trusted code runs in an isolated browser world, sharing each product document's DOM but not its preload globals. It is not a security boundary against someone who can edit the trusted application. Do not install third-party programs in this directory automatically.

The seed is installed once. Ordinary launches or upgrades never replace that copy with the factory version. An unrelated pre-existing project at the same location is not executed or overwritten. Move that project yourself before retrying initialization. A bad edit does not prevent the stock R12 UI from opening. The in-memory last good revision is not a backup across application restarts.

For source builds run `node scripts/compile-periphery-runtime.cjs` after changing the host runtime, and verify the projection with `node scripts/compile-periphery-runtime.cjs --check`. Do not hand-edit generated bundles. The editable application itself has no manual build step.
