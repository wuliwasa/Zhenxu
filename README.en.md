# Zhenxu · 帧序

[中文版](README.md) · [Developer guide in Chinese](frame/docs/源码和构建.md) · [Agent guide in Chinese](frame/docs/外部Agent接入.md) · [Notices](NOTICE.md)

Zhenxu is a local multi-track video editor for Windows. Edit manually, give instructions to the built-in assistant, or connect an external MCP agent. Review the timeline, compare a recut with its original at the same frame, and keep earlier versions. The editing interface is in Chinese.

![Zhenxu timeline with the included demo](docs/images/editor.png)

## Quick start

Use Windows 10 or 11 x64, [Node.js 24 x64](https://nodejs.org/) with npm, Windows PowerShell, curl, tar and the .NET Framework 4.x compiler included with Windows. Clone into a short, writable path.

~~~powershell
git clone https://github.com/wuliwasa/Zhenxu.git
cd Zhenxu
npm.cmd start
~~~

You can also extract the source ZIP and open **一键启动.cmd**. First launch fetches the locked npm dependencies, Electron, FFmpeg, FFprobe, and an embedded Python media runtime. Select **打开示例** to try the public demo. No existing Zhenxu installation, media files or cloud key is required.

## Version 1.26.5

Insert a full-frame effect from **特效**. Open **导出 → 交给 AE / 剪映 → 剪映草稿 → 关联原片**, enable **转为剪映原生特效** and click **生成剪映草稿**. This switch is off by default and appears only for compatible effect clips.

Jianying Pro receives four presets as editable purple clips. The mappings are 冲击波 → 冲击波, 重击震屏 → 震动, 漫画速度线 → 冲刺 and 冰蓝星雪 → 雪花. Timing is preserved. Jianying supplies the resources and default settings, so the look can differ and downloads or a membership may be required. Choose **保留成片效果** to render the original look into the shots.

## Version 1.26.4

Open **导出 → 交给 AE / 剪映 → 剪映草稿**, choose a mode and click **生成剪映草稿**. Open the new draft from the Jianying Pro home screen.

- **关联原片** links to the original media by default for supported clips. Leave room on the timeline and drag a clip edge out to reveal footage trimmed in Zhenxu. The draft stores full local paths. Keep the files in place and check for personal information before sharing.
- **保留成片效果** renders the shots with the original look and separate audio stems. Choose this for complex effects, grading or mixing. These shots have no extra footage beyond their cut points. To extend clips from a previous rendered draft, generate a new linked draft from the original Zhenxu project.

## Version 1.26.3

Drag the playhead to either edge to keep scrolling. Release or press Esc to stop. Preview holds the last complete frame while the next group of video layers and masks decodes.

Use **导出 → 交给 AE / 剪映 → 生成剪映草稿** to create a local draft for Jianying Pro. The new draft opens from its home page with ordered shots, audio stems and editable dialogue. Overlays, effects, transitions and titles are rendered into the shots. Keep the original project for layer edits. Tested with a synthetic project on Jianying Pro 12.2 for Windows. Manual import remains available.

## Version 1.26.2

Pause with **这里要改** in AI editing or **提意见** on the timeline. Leave several time-stamped comments, then paste one invitation into your agent's chat. Compare the proposed changes with A/B and keep only the ones you want. The original timeline remains available. Pending comments stay in the current session until you change timelines. For visual requests, the button area shows the temporary video sampling scope before copying. Existing grants never expand automatically.

For full edits the agent can review pictures next to timed speech and captions. The bridge checks the current revision for repeated source spans, short gaps, duplicate captions and double audio. Suspected obstructions and lookalike actions still need visual judgment.

Choose a client in **交给谁剪** (Codex by default), select your footage, describe the edit and click **复制给 Codex**. Paste the task into the client's chat and send it yourself. Keep the editor open. The client must have access to the local MCP bridge or command line. The selection neither sends a message nor authenticates a specific vendor. By default, copying a full edit task enables access to the current project, its script, later manual imports, music selection and the requested export for this session. Existing custom grants remain in effect.

To add music, drop a folder on **添加配乐文件夹** or in the **配乐** panel. The local library includes subfolders and skips duplicate audio. The agent can browse titles with `zx_music`, use a dedicated episode track first and place music with the `score` operation. Only selected tracks enter the project. Ask for “no music” to skip scoring. Source sampling and timeline checks flag near-complete joins, repeated source spans and missing music. **复制返工要求** copies a follow-up for the same chat. WorkBuddy is available in the client picker.

For multiple episodes, choose **批量剪辑**, select the episodes and send one task. After rendering and inspecting each result the client calls `zx_finish` to move on. For a range edit, use **AI 重剪**, send the invitation and compare the returned preview before accepting.

Use the review panel to inspect cuts and captions, or open the handbook to share the director skill. The Lite installer includes no model weights. Manual editing, external agent editing and export work without additional model downloads. Use Settings to add individual local .zxmodel packs.

## Optional components

Run one command from the root, then restart the editor.

- `npm.cmd run setup -- --python` for embedded Python, speech recognition and media analysis tools.
- `npm.cmd run setup -- --vision` for the local Qwen model and inference runtime.
- `npm.cmd run setup -- --fonts` for optional fonts.
- `npm.cmd run setup:full` for all of the above, about 5 GiB of downloads plus extraction space. Append `-- --cuda` for an additional CUDA backend. Your machine must provide compatible GPU libraries and drivers.

The development workspace lives in `bench\开发工作区`. Back up your projects and media before cleaning build folders. To configure an MCP client, open **外部连接** and choose the project permissions. Use the absolute path to `bench\开发工作区\zx-agent.exe` with argument `--mcp`. Ask the client to call `zx_handbook` first. Connected agents and remote services may process the project data you authorize.

Build the Lite installer with `npm.cmd run package:lite -- --installer`.

## Development

- `npm.cmd run build` builds without opening a window.
- `npm.cmd test` runs type checking, timeline tests, a real media export and MCP checks.
- `npm.cmd run test:ui` also drives isolated Electron windows.
- `npm.cmd run test:models` adds speech and vision tests. Install a Windows English desktop voice or supply a 10–12 second English test recording in `bench/recognition-test.wav` before generating the fixtures.
- `npm.cmd run package:win -- --installer` produces a local Windows build with sources, notices, integrity manifest and a two-file installer. Review all third-party distribution obligations before sharing binary builds.

The editor lives under [frame](frame/). The source includes the desktop renderer, editing engine, UI, agent, packaging tools, tests and the [public demo generator](scripts/lesson/). Models and vendor binaries are fetched separately.

Copyright © 2026 wuliwasa. Original Zhenxu code is licensed under [GPL-3.0-only](LICENSE). Third-party components retain their own licenses.
