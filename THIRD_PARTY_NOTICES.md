# Third-party components

FamilyTree project-owned code: [GNU AGPL-3.0-only](LICENSE). Dependencies remain under their respective licenses. This inventory is not a replacement for the complete original license and copyright notices in the corresponding distributions.

## JavaScript dependency lock

The committed npm lock contains 181 dependency entries (including transitive, dev and platform-specific optional packages). Declared license metadata:

| License | All entries | Not marked dev-only |
|---|---:|---:|
| MIT | 154 | 17 |
| Apache-2.0 | 6 | 0 |
| CC-BY-4.0 | 1 | 0 |
| ISC | 15 | 8 |
| BSD-3-Clause | 5 | 1 |

Main runtime dependencies: [React / React DOM](https://github.com/facebook/react) (MIT), [React Flow / xyflow](https://github.com/xyflow/xyflow) (MIT), Zustand (MIT), D3 packages (ISC/BSD/MIT depending on package). TypeScript is Apache-2.0; Vite, Vitest and Playwright are build/test tooling (MIT, MIT and Apache-2.0 respectively). caniuse-lite data (CC-BY-4.0) is a development dependency; retain attribution if redistributed.

## Python and native dependencies

| Component | Upstream license / review point |
|---|---|
| [FastAPI](https://github.com/fastapi/fastapi), [Pydantic](https://github.com/pydantic/pydantic), platformdirs | MIT |
| [Uvicorn](https://github.com/encode/uvicorn), Starlette | BSD-3-Clause |
| [Pillow](https://github.com/python-pillow/Pillow/blob/main/LICENSE) | MIT-CMU / historical permission notice; wheel may include separately licensed codecs |
| [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) | MIT |
| [OpenCV](https://github.com/opencv/opencv) / [opencv-python-headless](https://github.com/opencv/opencv-python) (optional) | Apache-2.0 core, MIT packaging, bundled FFmpeg LGPL-2.1 and other native notices |
| NumPy (optional detection) | BSD-3-Clause, native wheel notices |
| [PyInstaller](https://pyinstaller.org/en/stable/license.html) (optional packaging) | GPL with bootloader/distribution exception; review included bootloader and hooks |
| Python, SQLite, Tcl/Tk (if redistributed) | PSF license, public domain SQLite, Tcl/Tk terms; check actual packaged copies |

The exact installed versions and original notices must be checked per target OS. Lockfile declarations and this table are not a certification of every native binary's obligations.

## Reproducible audit

After installing the pinned Python and npm environments, run:

```sh
uv run --project backend --group mcp python scripts/audit_licenses.py --output release-out/license-audit
```

This writes a local report and copies discoverable LICENSE/COPYING/NOTICE and attribution files from installed dependencies. Review missing metadata/notices, optional packages and native wheel contents before redistribution. If redistributing a compiled frontend or desktop package, include applicable original notices and meet any source/relinking obligations. Source-only release does not bundle node_modules or wheels. The optional detection-enabled binary is not cleared merely by this audit.
