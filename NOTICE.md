# 帧序的许可与来源

Copyright © 2026 wuliwasa

帧序（Zhenxu）的原创程序、开发工具、文档和程序化练习工程采用 **GNU General Public License v3.0 only**（SPDX 标识 `GPL-3.0-only`）。完整条款见 [LICENSE](LICENSE)。本项目不作适销性或特定用途适用性的保证。

## 仓库中的内容

- [frame](frame/) 包含界面、时间线、桌面进程、外部 Agent 桥接、辅助工具与测试。第三方代码和声明保留原有许可，例如 [earcut](frame/assets/earcut-LICENSE.txt)。
- [scripts/lesson](scripts/lesson/) 提供《拾光》的轨道编排、镜头绘制、程序化声音和打包代码。[练习索引](frame/assets/study.json)与[回放索引](frame/assets/reel.json)用于校验配套文件。仓库中的截图来自这份公开工程，未嵌入用户音乐或真实剪辑项目。
- [frame/assets/open-fonts](frame/assets/open-fonts/) 包含字体来源、字重、校验值及相应的 SIL Open Font License 声明。[notices/models](notices/models/) 保存模型和推理工具的上游许可文本，归相应权利人所有。

## 在本机获取的内容

| 类别 | 版本、下载来源及核验依据 |
| --- | --- |
| npm、Electron | [frame/package-lock.json](frame/package-lock.json)、Electron 官方发行包的 checksums.json 和 [桌面依赖脚本](scripts/setup.cjs) |
| FFmpeg、FFprobe | [Gyan 的 Windows 构建](https://github.com/GyanD/codexffmpeg/releases/tag/9.1)，下载摘要固定在 scripts/setup.cjs |
| Python、音视频处理与推理后端 | [模型安装脚本](scripts/models.cjs) 和 [软件包与权重清单](scripts/runtime.lock.json)，含 [llama.cpp b13688](https://github.com/ggml-org/llama.cpp/tree/b13688) |
| 可选字体 | [字体清单与原始来源](frame/assets/open-fonts/catalog.json) |

各组件的作者、用途及完整构建中的许可位置见[第三方组件说明](frame/docs/许可与第三方来源.md)。程序通过各自的下载地址取得这些文件。帧序的许可不替代依赖、模型、字体或用户素材的许可。

## 分发

分发受 GPL 覆盖的改版时，请保留署名与许可，注明修改和日期，并按 GPL 第 5、6 条等适用条款提供对应源码。分发可执行版本前，核查实际包含的第三方组件、所需声明、对应源码和其他义务。可参考 [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html) 和 [FFmpeg 的许可说明](https://ffmpeg.org/legal.html)。
