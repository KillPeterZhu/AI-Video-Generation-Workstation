# Movies (`dsh-sandai-video`)

DeepSeek Harness（`>=0.2.2-rc.3`）独立 AI 视频创作工作台插件：接入 **Sand AI（MAGI-2）** 原生 REST API 及自定义多厂商兼容视频 API，零外部 npm 依赖，解压后可直接导入 DeepSeek Harness Desktop 本机运行。

仓库地址：<https://github.com/KillPeterZhu/AI-Video-Generation-Workstation>

## 核心功能

- **9:16 首页工程大厅**：
  - 支持鼠标滚轮横向浏览与自动居中吸附、边缘渐隐虚化、右上角「查看全部工程」总览视图；
  - 支持右键重命名与删除工程，进入/返回工程带有过渡动效；封面自动优先展示最新生成视频缩略图或工程图片。
- **独立工程分区存储**：
  - 每个工程拥有独立的素材库与 Agent 对话记录（Skill 全局共享）；
  - 自动在本地创建固定命名的英文目录（Windows 有 D 盘默认 `D:\Movies\projects\<YYYYMMDD_xxxxxx>\`，无 D 盘或非 Windows 自动回退到用户目录），内部分为 `content/`（工程配置、Agent/视频缓存、输出视频）与 `assets/`（素材库）；磁盘文件名统一英文，界面保留原始中文名称，重命名工程不改变磁盘路径。
- **无限画布多节点视频工作台**：
  - 默认 75% 缩放视图，空白区域鼠标直接拖拽平移、`Ctrl + 滚轮` 缩放、拖拽节点自动触发蓝色虚线吸附对齐辅助线；
  - 节点编号支持删除缺口自动复用，支持右键重命名/删除与 `Delete` 快捷键删除（含非空二次确认）；
  - 内置前后端 5 路并发调度队列，超额自动排队补位。
- **多模态素材库、打组与 `@` 引用**：
  - 严格校验媒体格式与编码规格：
    - 图片：JPEG、PNG、WEBP、BMP、TIFF、GIF、HEIC、HEIF（单工程 ≤10 张，单张 <30MB）
    - 视频：MP4 / MOV 容器，H.264/AVC 或 H.265/HEVC（MP4 音轨 AAC/MP3，MOV 音轨 AAC/MP3/PCM；≤5 段，单段 2–30 秒且总时长 ≤30 秒，单文件 ≤200MB）
    - 音频：WAV、MP3（≤5 段，单段 2–30 秒且总时长 ≤30 秒，单文件 ≤15MB）
  - 支持直接拖拽文件或整个文件夹递归导入，支持框选 / `Ctrl` 多选打组、向分组拖入素材及分组内右键移出；
  - 提示词支持 `@ImageN` / `@VideoN` / `@AudioN` 胶囊引用、悬停大图预览、删图同步清理引用，以及 **2000 字符上限**实时计数与独立编辑弹窗。
- **内置创作 Agent 与滚动上下文压缩**：
  - 调用宿主 DSH 大模型（如 DeepSeek 4.1 Flash），支持图片拖拽参考、`/` 触发全局 Skill、历史消息引用与改写重发、一键导入提示词到目标视频节点；
  - 内置 32k 上下文圆环进度监控，达到阈值（或手动点击圆环）自动将较早对话滚动压缩为结构化《视频创作设定卡》，兼顾长会话连贯性与 Token 节省。
- **多厂商视频 API 与桌面默认导出**：
  - 支持 Sand AI 国内站及自定义视频 API 地址 / 密钥 / 模型切换；
  - 生成的视频自动留存在工程 `outputs/` 目录，并默认导出到桌面（可在「设置」中自定义导出路径）。

## 导入到 DeepSeek Harness Desktop

> 插件为纯标准 ESM 模块，**无需运行 `npm install`**。

### 方式 1：图形界面导入（推荐）
1. 将插件压缩包解压到一个**长期固定、不会随意删除或移动**的本地目录（例如 `D:\DSH-Plugins\dsh-sandai-video`）。
   - 确保该目录下直接包含 `package.json`、`cordis.patch.yml`、`icon.svg`、`lib/`、`assets/`（不要套两层同名文件夹）。
2. 打开 **DeepSeek Harness Desktop**，进入 **Plugins → Add plugin**。
3. 选择解压后的 `dsh-sandai-video` 文件夹并确认安装启用。
4. 安装完成后，左侧边栏会出现 **「Movies」** 入口图标；如未立即显示，重启一次 DSH 即可。

### 方式 2：在 DSH 对话框中一键安装
在 DeepSeek Harness 对话框中直接输入（替换为你的实际目录路径）：
> 请使用 `plugin_manager install_bundle` 安装本地插件目录 `D:\DSH-Plugins\dsh-sandai-video`

## 首次使用配置
1. 点击左侧边栏 **「Movies」** 进入首页大厅，新建或打开一个工程。
2. 点击左下角 **「设置」**：
   - **API 密钥与地址**：填入你的 Sand AI API Key（默认国内站 `https://api.sandai.cn`），也可新增其他兼容视频 API 密钥与模型（仅保存在本机 `~/.dsh/sandai-video/config.json`）；
   - **视频导出路径**：默认为桌面，可按需修改。
3. 保存后即可开始创作。

## 二次开发与构建
前端源码按功能拆分为 `src/client/` 下的 15 个模块文件与 `styles.css`，运行以下命令重新打包生成 `lib/client.js` 并校验同步状态：

```bash
npm run build:client
npm run check:client
```

## 声明与使用须知
- 本插件为开源工具（MIT License），与 Sand AI 官方无隶属关系。
- 插件包含本地文件读写与导出接口，**仅限本机 DeepSeek Harness Desktop 环境使用**，请勿将 DSH 服务端口暴露至公网。
- 使用需自备 API Key，相关接口调用费用及生成内容的合规责任由使用者自行承担。
