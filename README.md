# 帧序 · Zhenxu

[English](README.en.md) · [开始剪辑](frame/docs/从这里开始.txt) · [连接 Agent](frame/docs/外部Agent接入.md) · [构建指南](frame/docs/源码和构建.md) · [参与开发](CONTRIBUTING.md)

**在 Windows 上，把素材和剧本交给 Agent，拿回一条可以逐帧修改的时间线。**

帧序是一款本地多轨剪辑器。你可以自己剪、交给内置助手，也可以让支持 MCP 的外部 Agent 在同一份工程里选镜、剪接、做字幕、混音和导出。已有成片里只有几秒不满意时，可以只改那一段。

![帧序专业编辑工作区，预览拾光镜头并编辑文字、画面和声音轨道](docs/images/editor.png)

## 第一次打开

使用 **Windows 10/11 x64** 和 **[Node.js 24 x64](https://nodejs.org/)**。这里提供的是帧序 1.25.0 源码，包含可编辑示例和启动脚本。电脑不需要预装帧序。

1. 在 GitHub 点 **Code → Download ZIP**，解压到可写的短路径，例如 `D:\Code\Zhenxu`。也可用 GitHub Desktop 克隆本仓库。
2. 双击 **一键启动.cmd**，等依赖下载和编译结束。首次需要联网获取 npm 依赖、Electron、FFmpeg、内置 Python 媒体运行库。请保留终端窗口直到退出程序。
3. 首页点 **打开示例**。试着在《拾光》的时间线上拖动播放头，点选一个镜头，再按空格键预览。工程内关窗会回到首页。

开发者可以在终端启动。

~~~powershell
git clone https://github.com/wuliwasa/Zhenxu.git
cd Zhenxu
npm.cmd start
~~~

### 1.25.0 精剪复审和轻量版

- 审片里可以逐镜查看合成帧和同秒字幕，回看剪口、修正断句或另存精剪稿。按 Shift F1，在「发给 Agent」里可以复制[导演精剪 Skill](frame/docs/skills/zhenxu-edit/SKILL.md)。
- 轻量安装包不包含模型权重，不会自动下载。外部直剪、手动剪辑、快速剪辑和导出均可用。有需要时在「偏好设置 → 模型与授权」选择单个 .zxmodel。识别字幕只需字幕包。
- 用 npm.cmd run package:lite -- --installer 构建轻量安装包。用 npm.cmd run package:win -- --installer 构建完整版。安装程序与对应的 .bin 要放在一起。

### 按需安装本机模型

基础启动可以手动剪辑、使用示例、运行快速分析和连接外部 Agent。需要本机语音转写和画面理解时，关闭开发版，在仓库根目录选择下面的命令，完成后重新启动。

| 需要的能力 | 命令 |
| --- | --- |
| 语音转写、降噪、分离、抠像与跟踪工具 | `npm.cmd run setup -- --python` |
| 本机视觉与文本分析 | `npm.cmd run setup -- --vision` |
| 13 个开源字体家族 | `npm.cmd run setup -- --fonts` |
| 上述全部能力 | `npm.cmd run setup:full` |
| 全部能力并准备可选 CUDA 后端 | `npm.cmd run setup:full -- --cuda` |

完整下载缓存约 5 GiB，还需预留解压与构建空间。本机模型使用 faster-whisper small 和 Qwen3.5-4B 等组件。推理速度取决于硬件。第三方运行库和权重从固定上游下载并校验，清单见 [NOTICE](NOTICE.md)。遇到下载或编译问题请看[构建与离线复用](frame/docs/源码和构建.md)。

## 在同一份工程里剪辑

### 交给 AI 剪

在首页选 **AI 剪辑**，新建单集或打开已有工程，导入镜头和剧本。可以这样描述意图。

> 按剧本顺序剪，优先保留人物原声和反应镜头。保留最后两秒停顿。只用我提供的配乐，对白时压低音乐。把不确定的台词标出来，留一版能继续改的时间线。

使用「专业编辑」可以检查各轨道和关键帧。批量处理时，每集各建一个子文件夹，再把上层目录拖进 AI 剪辑。勾选要处理的集数后启动队列。

![AI 模式显示本次编辑用到的素材、操作指针和轨道](docs/images/focus-trajectory.png)

### 只改选中的几秒

在专业编辑中点 **选范围**，拖出需要修改的时间段，再点 **AI 重剪**。只想选部分轨道时，按住 **Shift** 从空白处拖动框选。输入“切近景，保留这句原声和原来时长”。在同一帧切换 A、B 版，满意后采用，或继续提出修改。原时间线保留。

![同帧切换原版与重剪方案](docs/images/recut-compare.png)

### 看过程，恢复版本

开启过程留存后可查看剪辑记录、关键画面和当时的时间线。AI 指针在编辑器内显示操作过程，不接管系统鼠标。转交项目时按需选择是否附带过程。

![剪辑回放，查看步骤、当时的预览画面和轨道](docs/images/logbook.png)

### 让外部 Agent 直接剪

打开工程的 **外部连接**，核对授权内容，点 **复制给 Codex** 或复制对应客户端的配置。源码版启动后，桥接程序在 `bench\开发工作区\zx-agent.exe`，启动参数为 `--mcp`。使用绝对路径。第一次连接可以让 Agent 先调用 `zx_handbook` 阅读手册，再按你的要求处理当前工程。

- [外部 Agent 接入与权限](frame/docs/外部Agent接入.md) · [离线手册 HTML](frame/docs/帧序使用手册.html) · [版本说明](frame/docs/版本说明.md)
- 工程、预览和输出在本机。选择外部客户端或云端模型时，授权范围内的素材信息、文字或画面可能由该服务处理。把工程交给可信客户端，使用后可断开授权。密钥只填在本地设置里。
- 开发版工程保存在 `bench\开发工作区`。项目通常引用原始媒体。换电脑前请用「打包工程」，不要只复制工程文件或删除原片。

## 构建与测试

| 命令 | 用途 |
| --- | --- |
| `npm.cmd run build` | 编译桌面端和 Agent 桥接器，不打开窗口 |
| `npm.cmd test` | 类型检查、时间线与手势、示例、回放、选区重剪、实际导出与 MCP |
| `npm.cmd run test:ui` | 增加独立窗口中的重剪与 AI 模式操作 |
| `npm.cmd run test:models` | 增加本机语音转写和视觉复审，需要完整依赖与测试语音 |
| `npm.cmd run package:win -- --installer` | 构建完整程序、校验清单与 Windows 双文件安装包 |

[源码结构与更多测试](frame/docs/源码和构建.md) · [示例生成器](scripts/lesson/) · [贡献指南](CONTRIBUTING.md)

## 许可

Copyright © 2026 wuliwasa。帧序自研代码以 [GPL-3.0-only](LICENSE) 发布。你可以研究、修改和再分发。分发受 GPL 覆盖的修改版时，须遵守同一许可及对应源码要求。第三方依赖、字体和权重保留各自条款，详见 [第三方说明](frame/docs/许可与第三方来源.md)。
