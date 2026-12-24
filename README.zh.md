<p align="center">
  <img src="https://raw.githubusercontent.com/yindf/taskfold/master/assets/banner.zh.png" width="100%" alt="taskfold —— 给你的编程智能体，近乎无限的上下文" />
</p>

<p align="center"><b>给你的编程智能体，近乎无限的上下文</b></p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="https://github.com/yindf/taskfold/releases/latest">Releases</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

<p align="center">
  <a href="https://github.com/yindf/taskfold/releases/latest"><img src="https://img.shields.io/github/v/release/yindf/taskfold?style=flat-square&color=4c8dff" alt="最新版本"></a>
  <a href="https://www.npmjs.com/package/dsh-taskfold"><img src="https://img.shields.io/npm/v/dsh-taskfold?style=flat-square&color=cb3837" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT 许可"></a>
  <a href="https://github.com/topics/dsh-plugin"><img src="https://img.shields.io/badge/DeepSeek%20Harness-plugin-4c8dff?style=flat-square" alt="DeepSeek Harness 插件"></a>
</p>

**你的智能体在干活的同时，自己压缩自己的上下文。** 它把每一项工作都包进一个命名任务，做完就关闭；关闭的那段区间变成一条带标题的短摘要——摘要趁这段区间还在上下文里时写下，因此天生准确。没有命令要跑，也没有非管不可的东西。

什么都不丢：每次折叠都被完整归档，`fold_recall` 能把其中任何一段原样取回。

面向 [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh)（DSH）。

> **当前支持的最新 dsh 版本：`0.3.0-rc.5`。** dsh 的 rc 版本在本分支支持；dsh 的 alpha 版本在 [`alpha` 分支](https://github.com/yindf/taskfold/blob/alpha/README.zh.md#支持的-dsh-版本)支持。

## 它做什么

长会话会被自己的历史淹没：每个请求都在重发几小时前就完成的工作——旧的工具输出、调试日志、失败的尝试。成本越滚越高，模型注意力被稀释，上下文窗口迟早被塞满。

taskfold 在完成的工作刚做完的那一刻，就把它移出表层：

```
task_begin("修复登录 bug")   … 干活 …   task_end("修复登录 bug")

→  「修复登录 bug」——一条带标题的摘要：试了什么、什么失败了以及为什么，
   改了什么、用户拍板了什么
```

智能体开工前开任务、完工后关闭。关闭**就是**折叠：这段区间塌缩成那条摘要，原始消息原样归档。

## 自主压缩

智能体出于自己的判断、在任务边界上压缩——不是等某个 token 计数器判定窗口快满。这就是它与 dsh 内置压缩的区别，而两者可以叠加：

| | dsh 内置压缩 | taskfold |
| --- | --- | --- |
| 触发 | token 压力 | 智能体，在每个任务边界 |
| 触发时机 | 窗口快满时 | 工作完成时 |
| 摘要来源 | 已经过时的历史 | 区间仍在上下文里时 |
| 范围 | 一段按 token 划定的区间 | 一个命名任务，带标题 |
| 读回原始内容 | 重新总结 | `fold_recall({ fold: N })` 返回原始消息 |
| 上下文窗口 | 一直填到触发为止 | 很少被填满，于是更晚触发或根本不触发 |

- **准确是构造出来的。** 摘要只写一次，写的时候它描述的那段区间还在上下文里——绝不是「摘要的摘要」。
- **可导航。** 每次折叠都带标题，长会话始终可以扫读。
- **对缓存友好。** 折叠只改写历史中段；稳定前缀（系统提示词、工具、更早的上下文）保持缓存命中。
- **护栏，不是噪音。** 智能体忘记纪律时，它的上下文里会出现一条简短提示。提示是事件而非状态：只在条件出现或措辞变化时发布一条，条件解除后什么都不发；没有包装标签、没有取代声明、也没有过期通知。

## 省了多少（实测）

一次真实会话——411 个模型步、26 次折叠——数字直接读自 harness 自己的用量记录：

| | 不折叠 | 用 taskfold |
| --- | --- | --- |
| 提示 token 总量 | 142,654,308 | 52,127,098（**−63.5%**） |
| 单次请求最大体积 | 594,909 | 206,896（−65%） |
| 峰值上下文窗口占用 | 59.5% | 20.7% |

- 折叠把 **441,100 token** 的已完成工作移出表层；这些历史本来会在之后每个请求里被重发一遍，累计下来就是 **90,527,210 token 从未发出**。
- 生成那 26 条摘要花了 3,550,270 token——相当于节省量的 3.9%，且其中大部分是缓存读取。
- 最大的一次折叠，一次调用就从对话里移走了 40,422 token。

这些被省下的 token 大多是缓存**读取**而非全新输入——单价更低，但依然计费、依然占窗口。会话再长一些，这就成了「还在窗口内」和「已经塞满」的区别。

一次会话、一种任务形态——你的数字会不同。关键是机制：完成的工作离开表层，稳定前缀持续命中，模型带走的是经验而不是流水账。

## 安装

### 在 dsh Desktop 里安装（推荐）

1. 打开 dsh Desktop，在侧边栏进入 **插件** 页。
2. 点右上角的 **添加插件**。
3. 在 **包名或地址** 一栏填 `dsh-taskfold`。安装框会替你跑 pnpm：
   - **想在新版本一发布就装上？钉住它**——`dsh-taskfold@<version>`，版本号从 [版本列表](https://www.npmjs.com/package/dsh-taskfold?activeTab=versions) 取。dsh Desktop 自带的 pnpm 11 会让发布不满 24 h 的版本对裸包名不可见，显式写版本即可覆盖这一点；pnpm 还会把它记进 profile 的 `minimumReleaseAgeExclude`。**0.37.7 与 0.38.0 千万别装**——它们装不上（`ERR_PNPM_LINKED_PKG_DIR_NOT_FOUND`），npm 上已标记 deprecated；
   - **完全绕过 npm：**粘[最新 Release](https://github.com/yindf/taskfold/releases/latest) 里预构建的 `.tgz`——tarball 不受发布时长策略限制；
   - **跟分支走：**`github:yindf/taskfold#master`（rc 通道）或 `github:yindf/taskfold#alpha`（alpha 通道）——要求本机能直连 GitHub；
   - **本机路径**必须指向一个**副本**，绝不能指向你的工作检出：插件管理器会把装进来的东西当成自己的（会在它旁边留下 `dsh-taskfold.frozen-*.bak` 快照，升级时整个替换目录）。
4. **安装源** 保持「默认安装源」；中国大陆网络可以改选「中国大陆镜像源」再试。
5. 点 **安装**，等它显示「已安装，下次启动后加载。」，再点 **立即启用**。
6. **重启 dsh Desktop**——插件组合只在启动时求值。回到 **插件** 页，应看到 **Taskfold** 卡片写着 `包含的组件 · 共 2 个 · 2 运行中`（`taskfold` 与 `taskfold-client`）；折叠下限与任务栏开关就在这张卡片上（见[设置](#设置)）。
7. 升级请先 **卸载** 再装新版本——界面明确说明暂不支持自动更新，卸载后它提供的功能也随之消失。

安装框会把依赖与 bundle 条目写进当前 profile（dsh Desktop 用 `desktop`）；除此之外不需要任何手工配置。

### 命令行

`dsh plugin --profile <name> add` 就是上面对话框的 shell 等价物。`desktop` 是 dsh Desktop 的 profile，`web` 是 DSH Web GUI 的——按你实际运行的那个来选：

```sh
# npm 上的最新发布
dsh plugin --profile desktop add dsh-taskfold

# 钉住某个版本——发布不满 24 h 时必须钉；0.37.7/0.38.0 装不上
dsh plugin --profile desktop add dsh-taskfold@<version>

# 某个通道的分支（引号不能省：# 在 sh 里是注释）
dsh plugin --profile web add "github:yindf/taskfold#master"
dsh plugin --profile web add "github:yindf/taskfold#alpha"
```

无论用哪种方式安装，装完都要重启 dsh：该 profile 上的每个会话从此就拥有这些工具。

### 通道、npm 包与发布资产

- npm 上的 [`dsh-taskfold`](https://www.npmjs.com/package/dsh-taskfold) 是**预构建包**——免去 dsh 的 `allowBuilds` 构建授权。
- 0.37.6 起，发布流程**只对 rc 通道（`master`）**发布到 npm：alpha 通道的发版只出 GitHub Release，从不进 npm。裸包名因此跟随 rc 通道的最新版本——要确定性就用 `@version` 钉住，或直接填分支的 Git 地址。
- **通道分支：**`master` 承载 rc 通道，`alpha` 承载 alpha 通道。本分支记录 rc 通道的支持范围（见[支持的 dsh 版本](#支持的-dsh-版本)）；alpha 通道的记录在 [alpha 分支](https://github.com/yindf/taskfold/blob/alpha/README.zh.md#支持的-dsh-版本)。
- 每个 Release 都附带预构建的 `dsh-taskfold-<version>.tgz`。插件市场会提供该资产——或 npm 包——而不是源码构建命令，这同样免去 dsh 的 `allowBuilds` 构建授权。见[最新 Release](https://github.com/yindf/taskfold/releases/latest)。

## 工具

四个智能体工具（外加前面的提示）：

| 工具 | 一句话 |
| --- | --- |
| `task_begin({ name })` | 开一个命名任务。 |
| `task_end({ name })` | 关闭它，并把整段区间折叠成一条带标题的摘要。 |
| `list_folds` | 列出全部折叠（编号、大小、标题）。 |
| `fold_recall({ fold })` | 按需取回任意折叠的原始内容。 |

- 开启中的任务跨重启不丢；关闭有良序（最内层先关），关闭失败不会破坏任何东西——重试即可。
- 总结指令明确要求保留用户的关键决策与反馈（措辞重要处原文照录）、踩过的坑和*为什么*失败、改了什么，以及最终结果。

在 Web GUI 中，当前打开的任务栈还可以作为常驻 dock 显示在输入框上方（和 todo 面板一样）——默认隐藏，在插件页用 `showTaskBar` 打开：最外层在前、最内层任务高亮，并带 closing/pending 计数——直接读会话的 `taskMarks` 投影，不追加任何事件。

<img src="https://raw.githubusercontent.com/yindf/taskfold/master/assets/screenshot-tasks.png" width="100%" alt="常驻在输入框上方的任务栈：嵌套的打开任务、最内层高亮，每个已结束的任务各占一行 folding">

<img src="https://raw.githubusercontent.com/yindf/taskfold/master/assets/screenshot-tasks-collapsed.png" width="100%" alt="同一任务栈折叠成一行，旁边是 lifecycle 提示交给模型的任务栈行">

## 设置

两项设置，位于宿主的 **插件页**，以「Taskfold」卡片呈现（宿主服务 taskfold 命名空间期间由浏览器端注册——不用环境变量，也无需重启）：

| 设置 | 默认 | 取值 | 作用 |
| --- | --- | --- | --- |
| `minSpanTokens` | `2000` | 整数 `0`–`1000000` | 已关闭任务的区间至少要携带多少估算 token，才值得发起一次摘要调用。 |
| `showTaskBar` | `false` | 开 / 关 | 在对话输入框旁显示任务栈 dock。 |

**`minSpanTokens`** 按一种区分中日韩字符的启发式，对区间内的消息文本估算 token 数，在任何模型调用之前就算出——速率常数已按实测 `shadowedTokenCount` 校准，估算值整体偏低约 7%，方向保守。修改由表单 schema 校验、持久化到当前 profile 配置，并**即时生效**：下一次关闭（或回退落定）按新的下限判定。

- **低于下限的区间不折叠直接关闭——且永久如此。** 判定在关闭当时做出，记录在 `Task ended` 结果本身里（0.37.6）：该区间根本不进入归档队列，因此不存在重开路径。回溯折叠已落定的区间要改写表层，并使其后方的 provider 前缀缓存整体失效，这笔代价任何小折叠都省不回来。
- **边界情况。** `0` 折叠一切；无法计量的区间始终折叠；不可用的数值（非整数、负数）回退到默认值，绝不抛错，且表单会拒绝 `0`–`1000000` 之外的保存。
- **关闭时还调用了其他工具的区间**——`task_end` 执行时这些伙伴结果尚未落地——回退到 drain 侧的内存落定，重启后重新测量。
- **为什么是 2000：** 对两周会话日志的实测表明，摘要调用的固定开销使 ~1000 token 以下的区间稳亏，而 2000 保留了 2 倍安全边际。推导见 [docs/fold-floor.md](docs/fold-floor.md)。

**`showTaskBar`** 默认隐藏，所以新 profile 不打开开关就没有这条 dock；显示或隐藏都不影响折叠。唯一的兜底可见是有意保留的：命名空间未被服务或设置服务缺失时仍然显示，因为 dock 的注册本身不依赖设置服务就能渲染。

## 支持的 dsh 版本

对照 `@deepseek-ai/dsh-app-boot@0.3.0-rc.5`，在桌面端自带的运行时（node `24.22.3`，也是该宿主声明的下限）上**把整套探针跑了一遍**。上一条记录（`0.2.2-rc.5`，2026-12-02）被宿主的 0.2.2 → 0.3.0 线路变更甩在了后面：

| 检查项 | 结果 |
| --- | --- |
| 本次替换掉的记录 | 已发布的 **v0.40.1 在 `0.3.0-rc.5` 上被拒绝**：真实门禁返回 unmet-requirements 对象（`@deepseek-ai/dsh ^0.2.0-rc.1`），真实独立 profile 一行都组合不出来——`dsh: skipping profile bundle "dsh-taskfold": Plugin dsh-taskfold@0.40.1 is incompatible with dsh 0.3.0-rc.5`。这条判定背后有三个耦合面已经变了；v0.40.2 修复它们。 |
| 兼容门禁 | 用 rc.5 宿主里真实的 `evaluatePluginCompatibility`：v0.40.2 **13/13 断言通过**——正向判定为 `undefined`（无 unmet 需求）；三条反向对照（全部 peer 强制为 `^0.1.7-rc.1`、只强制一个 peer、真实 manifest 对注入的 `0.1.7-rc.1` 运行时）都被拒绝并给出 unmet-requirements 对象——所以通过不是空转。 |
| `peerDependencies` | `@deepseek-ai/dsh`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/dsh-llm`——均为 `^0.3.0-rc.2`，在 rc.5 运行时上全部满足；该下限同时覆盖 rc 通道的 npm `latest`（`0.3.0-rc.4`）。manifest 未声明 `engines`。 |
| 插件绑定的宿主 API | **64/64 项机器校验通过，0 失败**——7 个 service、3 个 hook、6 个方法、`BasicCompactionEngine` 子类化契约（`compactRegion`/`summarize` 参数个数、`Config`、真实子类化）、真实驱动（而非只查类型）的 `BlockAssembler`、schemastery 的 CJS 链与插件的精确 `Config` schema、插件自己的 `resolveBlockAssembler()`、引擎构造（**旧 shim 在该宿主上直接抛错；新 shim 能构造出基类，并在注册失败时退化为惰性句柄**）、取代已移除 `source` 的身份判别、它引用的全部 `@deepseek-ai/*` 说明符，以及客户端面。 |
| 引擎真的被驱动了一次 | **10/10**——用发布版的 `createFoldEngine` 对已安装的 rc.5 包建出引擎，再用合成的 `BlockAssembler` 流驱动一次 `summarize()`（不接 provider、不产生费用）：恰好一次 `purpose: 'compaction'` 调用、`maxTokens` 被剥离、信封为 `前缀 + span + 本插件指令`、宿主的 `toolHistory` 头部随请求同行、`isOwnFoldRequest === true`、标题由引擎构造，`## Fold archive` 页脚计数的正是**被遮蔽的 span**（3 条消息）。 |
| 客户端契约 | **检查 29 项 / 存在 27 项 / 缺失 0 项**（2 项为信息性）——`conversation.input.dock`、`plugins.bundle.config`、`slots.inject`/`slots.register`、`configForms`/`whileServed`、`window.__ModuleLoader__`、`ctx.provide("locale", …)`、primitives 的 `SettingsFormModel`/`settingsNumberField`/`SettingsForm`/`SettingsValueField`/`Switch`（现在从 `dsh-client-ui-primitives/lib/client.js` 读取，因为该包的根入口已变成空的宿主入口），以及该 bundle **两个** `require()` 说明符：`react` 由 `@deepseek-ai/dsh-client-ui-react` 这条 `immediately` 行的 `provides` 映射提供（React 19.3）；`@deepseek-ai/dsh-client-ui-primitives` 由该行以完全相同的裸 id 注册（`resolveModuleId` 优先精确 id，否则去掉 `/client`）。 |
| 离线套件 | **258 个测试，258 通过，0 失败**，覆盖 16 个 `test/*.mjs` 文件（`npm test`，node `24.22.3`）。本轮新增 `test/checkpoint-swap.test.mjs`：用记录型的 `llm.stream` 驱动 `apply()`，在真实请求形状上断言改写后的判别条件。 |
| 独立探针宿主 | 真实的 rc.5 宿主在独立 `DSH_HOME` 下启动 v0.40.2：`--dump-config` 组合出**两行且都未被禁用**；`settings/describe` 服务 **34 个命名空间**，其中 `ns=taskfold {"minSpanTokens":2000,"showTaskBar":false} applies="live"`，两个 schema 叶子都有取自插件源码的描述；客户端行是 **98 条**启动图里 `phase=application` 的活跃条目；实际下发的客户端 bundle 与本检出 **753/753 行**一致（只差注入的 `sourcemap` 尾巴）；stdout 83 B，**stderr 0 B**。 |
| 宿主面差异 | 插件绑定的 20 个包，`0.2.2-rc.5` → `0.3.0-rc.5`：20 个全部升版本，**17 个有运行时代码差异**，3 个运行时完全一致（`dsh-session-persistence`、`dsh-client-ui-settings`，以及 `schemastery`——`3.19.0` → `3.20.1` 但文件相同）。 |
| 升级指南 | 差异跨 `docs/upgrade-guide/v0.2.3-alpha.1` … `v0.3.0-rc.2`。有五条触及本插件，且都已处理：node `24.22.3` 下限；ui-slots/ui-primitives/ui-dockkit 变成 `immediately` 动态包；React 18.3 换为 React 19；`ctx.sessions` 迁到 `dsh-session-store`；以及 Session 状态迁到 `ctx.sessionData`（`sessionProjections.register` 作为有文档的兼容包装保留下来，本插件正在用它；`toolHistory()` 现在可能抛 `SESSION_STATE_UNREGISTERED`，折叠路径已做防护）。 |
| 非同步的邻居包 | `schemastery` `3.20.1`、`@deepseek-ai/cordis` `4.2.1`、`@deepseek-ai/cosmokit` `1.10.1`。 |
| 发现并修复的漂移 | 三处耦合面，都在那条拒绝判定背后：(1) 压缩基类现在**在构造函数里注册一个 session projection**，旧 shim 的 `new ScopedEngine(shim, { auto: false })` 因此抛错，**任何任务都无法折叠**；(2) 压缩指令失去了 `source`，详细检查点替换因此静默失效（fail-open、不可见）；(3) summarizer 现在发送 `toolHistory: session.toolHistory()`，缺少该头部的折叠信封不再是主请求的严格前缀，其 span 会被重新计费。 |
| 未验证 | 真实的模型请求（探针宿主没有 provider）；以及 `scripts/verify-cache.mjs --since-restart`——它需要本宿主上产生的、含折叠的会话日志，而桌面 profile 里这些行是禁用的，因此没有这样的日志。其结构性前提由离线套件钉住（`test/fold-engine.test.mjs`、`test/verify-cache.test.mjs`）。 |

- **rc 通道——支持到 `0.3.0-rc.5`**（2026-12-24 实测——完整探针组合）。桌面载荷：runtime manifest 里的 `desktopVersion` = `0.3.0-rc.5`。
- **alpha 通道——请用 `#alpha` 安装**（`dsh plugin --profile web add "github:yindf/taskfold#alpha"`，即 alpha 分支）；alpha 构建的支持版本记录在 [alpha 分支的 README](https://github.com/yindf/taskfold/blob/alpha/README.zh.md#支持的-dsh-版本)。
- **边界：下界已强制，上界未测试。** 插件把宿主耦合面声明在 `peerDependencies`（`^0.3.0-rc.2`）：dsh 0.3.0-rc.2+ 宿主在安装与启动/重组合时检查这些范围，因此不兼容的宿主会得到 `incompatible-version` 判定、bundle 被跳过，而不是带着坏代码加载。停留在 **0.2.x rc 线路上的宿主请安装 v0.40.1**，它的 `^0.2.0-rc.1` 下限与之匹配——两个版本是各自线路的落点，不是彼此的降级。比该检查本身更旧的宿主没有任何协商——在那些宿主上，折叠会降级（任务照常关闭、只是不折叠），而不会损坏数据。每次 dsh 升级后，请复核本节并按实测结果更新它。
- **可选钩子：`agent/turn-stopping`**——0.26.0 起归档排干还会在回合结束时运行，趁 provider 前缀缓存还热时折叠回合末交付的内容。没有该钩子的宿主保持原来的纯 pre-step 语义（折叠照常发生，只是晚一个回合）；注册语句整体包裹，钩子缺失不会破坏 `apply()`。

## 维护者须知

**目录结构**

- `plugins/`——**一个**挂载的宿主行 `taskfold.mjs`，以包子路径 `dsh-taskfold/plugins` 挂载。bundle patch 只声明一个宿主组件，所以插件页显示两行：这一行，以及由它自己的组件包名 `dsh-taskfold-client` 挂载的客户端行。`compact-stats.mjs` 是被该行 import 的普通模块，不是行。
- `plugins/` 下共享的纯模块——`events.mjs`、`task-marks.mjs`、`fold-instruction.mjs`、`fold-engine.mjs`、`fold-drain.mjs`、`fold-settings.mjs`、`lifecycle-nudges.mjs`、`lifecycle-injection.mjs`、`span-preview.mjs`；浏览器一半：`task-stack-ui.mjs`（dock 的唯一事实源）与 `fold-settings-ui.mjs`（插件页设置卡），两者均由 `scripts/build-client.mjs` 生成到 `client/taskfold-client.mjs`。
- `client/`——嵌套的 `dsh-taskfold-client` 包，拥有浏览器 bundle。一个客户端包只能有**一个**属主 Loader 行，而宿主一半已经占用了根包的行。它**作为独立 npm 包发布**，根包在 `dependencies` 里以注册表版本范围声明它，于是 dsh-app-boot 的依赖闭包会发布这个名字，该行以裸包名挂载而非 `file:///` 路径，消费方的 pnpm 也能真正装上它——`file:`/`link:` 这类说明符是相对**安装者**的 workspace 根解析，而不是相对本包解析，这正是 0.38.0 完全装不上的原因。
- `scripts/`——`release.mjs`、`verify-cache.mjs`、`build-client.mjs`；`test/`（`npm test`）；`assets/`（README banner、仓库设置里要上传的社交预览图，以及 `screenshots.json` 列出的商店截图）；`docs/`（`docs/README.md` 索引，加上 `docs/design/` 笔记与 `docs/adr/` 决策——有意排除在 npm 包之外）；`CHANGELOG.md`。

**本地化**

- 每一处用户可见界面都同时提供英文与简体中文。设置卡片的文案经宿主 locale 服务解析（字典 `settings.taskfold`）。
- dock 的注册刻意不声明 locale 依赖——locale 服务可用时，bundle 接线一个绑定该服务的读取器（字典 `ui.taskfold`），否则打印内置的英文文案，因此在任何部署上都能渲染。
- 包导出 `locale/en.json` + `locale/zh.json`（插件页页头与 npm 简介），并为每个挂载组件导出一份行级 locale：宿主行用 `plugins/locale/*.json`，经它挂载的子路径（`dsh-taskfold/plugins`）解析；客户端行用 `client/locale/*.json`，经它自己的包名解析。于是插件页按当前语言显示每一行的标题与一行简介，而不再回退到 `package.json` 的英文文案。
- 两行的标题都刻意不同于行 id 与模块名：`client.js` 只在标题与行 id 不同时才打印 id，只在标题与模块名不同时才打印模块名，于是每一行都渲染出与官方 bundle 的行相同的四行——标题、简介、行 id、模块名。客户端一半的 `package.json` 依旧不写 description，因此行简介只可能来自它的 locale 文件。

**发版**

- `node scripts/release.mjs draft` → 审阅 CHANGELOG 条目 → `node scripts/release.mjs release`。CHANGELOG 是版本号的唯一事实源。
- 当 `NPM_TOKEN` 环境变量存在时，`release`（及其 PENDING 续跑）还会发布到 npm——须为 **automation 类型**令牌，因为开了 2FA 的账号会在发布时拒绝 granular 令牌的 OTP。该步骤幂等（注册表上已有的版本是空操作），其失败也绝不回滚 git 侧的发布；令牌取自进程环境，在 Windows 上则取自用户级变量。
- 若该步骤被跳过或失败，用 `node scripts/release.mjs npm [--version X.Y.Z]` 单独（重新）发布一个已发布的版本——只有 `package.json`、本地 `v<version>` tag、干净的工作区，以及与 tag 内容一致的工作区都表明这个检出确实就是那个发布版本时，它才肯发。
- **发布的是两个包，且客户端包先发**：根包 manifest 里写着 `dsh-taskfold-client` 的版本号，所以根包若先于客户端包发布，在客户端包落地前所有消费者都会 404（两个包各自探测、各自发布，因此重跑只会补上缺的那一半）。发布前，`assertClientDependencyResolvable` 会拒绝任何不是注册表版本范围形式的客户端依赖——`file:`/`link:`/`workspace:` 说明符相对**消费者**的 workspace 根解析，会让每一次安装都失败，这正是 0.38.0 发布出去的样子。
- **通道分支**（0.34.6 起）：`master` 只承载 rc 通道发版——它停留在最新的已验证 rc 版本；alpha 通道发版发生在 `alpha` 分支上，其提交与 tag 承载 alpha 验证过的工作（在 `alpha` 分支上跑 draft/release；脚本推送当前分支与 tag）。
- 若一次发版改变了支持的 dsh 版本，发版前先更新**两份** README（README.md + README.zh.md）里的「支持的 dsh 版本」一节——release 脚本会提醒你。每个分支只记录在**本分支上**验证过的内容：本通道一条最新验证版本（被取代的条目删除），另一通道只放一条指向对方分支 README 的**链接**——绝不抄版本号。

**折叠缓存校验是流程的一部分。** 每次 dsh 升级后——以及任何触及折叠信封的发版前——对一份 live 会话日志跑 `node scripts/verify-cache.mjs --since-restart`，并把数字记进 CHANGELOG 条目。当某次折叠的摘要调用重新为它的区间付费时，脚本以非零码退出——判据是 `uncached − span > --tail-budget`，即 tail 为正，这正是前缀信封不再匹配宿主摘要输入的 signature。离线套件只能钉住结构前提（一个 system 消息、严格前缀）；真实的缓存读取只能由 live 日志给出。

设计决策与历史见 `CHANGELOG.md` 与 `docs/`（`docs/README.md` 是索引；`docs/design/` 笔记与 `docs/adr/` 决策随仓库发布，不随 npm 包发布）。

## 如果它帮你省下了 token

点一个 star 能让更多 dsh 用户找到它——在这个生态里，插件就是靠这个被发现的。你自己会话里的实测数字，欢迎贴到 [Discussions](https://github.com/yindf/taskfold/discussions)。

## 许可

MIT。基于 DeepSeek Harness（`@deepseek-ai/*`，MIT）公开包开发。
