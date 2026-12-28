# SENTINEL · 公链节点升级与充提变更 AI 评估台

面向数字资产交易所、托管机构与钱包基础设施团队的**只读公链升级自动盯盘与充提风控研判系统**。针对钱包接入 **`ZAN` / `Chainstack` 等外部商用节点供应商** 的生产架构，系统每日自动追踪已上币公链的 **官方 GitHub 跨版本差集**、**主网实时区块高度与出块时钟** 以及 **双供应商实时服务状态**，通过多步工具调度 AI Agent 精读英文变更原文，一键产出《节点供应商确认与切流单》、《钱包研发兼容核对项》与《运营对外中英文充提公告》。

![SENTINEL 极简盯盘首屏](docs/images/sentinel-overview.png)

---

## 一、解决的核心业务痛点

在使用外部商用 RPC 节点（`ZAN` + `Chainstack` 主备架构）的交易平台中，公链客户端频繁发版仍带来三类高频工程与风控挑战：

1. **供应商升级底层节点 ≠ 交易所无需挂起充提**：主网硬分叉（如 Polygon `Salvador` 或 Ethereum 硬分叉）激活瞬间存在短暂分叉重组（Reorg）及不同供应商升级进度不一的链分裂风险，平台必须在分叉前 `T - 30min` 主动挂起充提，并提前与主备供应商双向确认升级进度与区块哈希一致性。
2. **跨版本隐藏的 JSON-RPC 接口兼容风险**：生产基线往往跨越多个小版本（如 `v1.17.7 → v1.17.11` 或 `v3.12.2 → v3.13.0`），仅看最新版摘要极易漏掉中间版本的底层安全补丁或 JSON-RPC 参数校验变更（如 `eth_call` 必填项拒绝传入 `null`），导致供应商升级后钱包扫块或手续费预估异常。
3. **测试网排期与候选版引发的误报停机**：大量官方 Release 虽标注 `Mandatory Update Required`，实则仅针对测试网（如 BSC `Chapel`）或属于 `rc / alpha` 候选包；传统关键词告警极易诱发误发主网暂停充提公告。

---

## 二、项目核心亮点与技术创新

### 1. 「AI 自主推理 + 确定性工程核验」双轨 Agent 架构
系统拒绝纯 Prompt 套壳与死板硬编码，严格按照金融基础设施可靠性标准划分 AI 与确定性工具的边界：

```mermaid
flowchart LR
  A["已上币公链台账<br/>基线版本 · 确认块数 · 主备供应商"] --> B["多步工具调度 AI Agent<br/>自主选择核验工具与取证终点"]
  B --> T1["工具 1: 跨版本切片<br/>GitHub Atom / 突发通知"]
  B --> T2["工具 2: 链上区块时钟<br/>实时块高 · UTC+8 T-30min 倒推"]
  B --> T3["工具 3: 双供应商状态核验<br/>ZAN & Chainstack API + RPC 版本"]
  B --> T4["工具 4: 钱包 RPC 契约核对<br/>确认阈值 · 双线自动容灾评估"]
  T1 & T2 & T3 & T4 --> C["✦ AI 英文原文语义精读<br/>提炼核心变更 · 区分节点内部与钱包 RPC 影响"]
  C --> G["确定性安全护栏 & 数字防幻觉校验"]
  G --> D1["供应商确认与切流单<br/>含中英文技术群问询函"]
  G --> D2["钱包研发兼容核对项<br/>RPC 接口与回执回归清单"]
  G --> D3["运营对外双语充提公告<br/>或测试网防误报自动拦截"]
```

| 能力维度 | 执行引擎 | 设计价值 |
| --- | --- | --- |
| **多步核验工具自主调度 (`E1..E4`)** | **✦ AI 实时推理** | Agent 根据已获取证据动态决策下一步调用哪个核验工具，或在识别到 `rc/alpha` 候选版时主动提前终止取证。 |
| **非结构化英文 Release / 邮件语义精读** | **✦ AI 实时推理** | 直接阅读跨版本英文变更原文或突发维护通知，自动剥离容器镜像哈希等噪音，精准区分“供应商节点后台吸收”与“钱包 JSON-RPC 调用方影响”。 |
| **三方协同单定制要点生成** | **✦ AI 实时推理** | 结合当前版本真实改动，动态撰写针对 `ZAN / Chainstack` 技术支持的专属核实问题及钱包研发接口排查建议，零链名硬编码。 |
| **上下文挂载实时追问（`✦ 追问 AI 研判官`）** | **✦ AI 实时推理** | 展开任一公链即可基于该链真实英文 Release 原文、实时块高与供应商状态进行多轮自然语言技术追问。 |
| **语义版本切片、`UTC+8` 区块算术与安全护栏** | **⚙ 确定性程序** | 跨版本区间切分、`(目标分叉高度 - 当前高度) × 出块秒数` 精确时间窗换算、数字防幻觉过滤及底线安全护栏 100% 由程序计算，确保零算术幻觉。 |

### 2. 渐进式披露可视化轨迹工作台
首屏采用三维暗金星轨画布与极简一屏盯盘矩阵；点击任一公链平滑展开内嵌抽屉，完整呈现 **`✦ AI 原文语义精读` 面板**、**水平工具决策轨迹链**、**SVG 贝塞尔升级影响传递图** 与 **`✦ 追问 AI 研判官` 交互问答栏**。

![SENTINEL AI 研判轨迹与三方协同单](docs/images/sentinel-ai-trajectory.png)

### 3. ZAN & Chainstack 双供应商实时健康联动
内置供应商状态核验引擎（`lab/server/vendors.mjs`），直连 `status.zan.top` 与 `status.chainstack.com` 官方状态接口并探测节点 `web3_clientVersion` / `getVersion`。当检出单边供应商区域性能降级时，自动在切流单中输出网关主流量锁定预警与中英文客户群升级确认函。

### 4. 防误报公告自动拦截机制
针对仅测试网硬分叉（如 `Mainnet activation is not scheduled`）、`rc / alpha / pre-*` 候选预览版，以及可依托 `ZAN + Chainstack` 主备双线无感切换的常规安全/RPC 更新，运营面板自动触发绿色 **「已拦截对外停充提公告」** 并附内部值班口径，避免误发公告引发用户恐慌。

### 5. 14+ 主流公链目录零代码接入 & 每日定时自动巡检
- **零代码动态扩展**：内置并与 ZAN 官方支持网络同步 **14+ 条主流公链目录**（`Optimism`、`Base`、`Avalanche C-Chain`、`Mantle`、`Aptos`、`Starknet`、`opBNB`、`Scroll`、`Taiko`、`Linea`、`Sonic`、`Sei`、`Berachain`、`Gnosis` 等），下拉即自动带出官方 GitHub 仓库、主网 RPC 与主备供应商配置，并支持 SSRF 安全校验。
- **突发通知 / 邮件应急推算**：当公链项目方在社交媒体突发通知未来分叉区块高度（尚未发布 GitHub Release）或收到供应商维护邮件时，粘贴原文即可由 AI 解读意图并自动倒推精确到分钟的北京时间 `T - 30min` 停充提窗口。
- **后台定时自动巡检**：内置 `Asia/Shanghai (UTC+8)` 每日定时巡检调度器，支持一键批量巡检全链并导出 Markdown 巡检日报。

### 6. 本地离线 Metal 推理 + 云端大模型 API 双擎支持
- **本地离线引擎**：支持 Apple Silicon Metal GPU 加速运行 `Qwen3-0.6B` / `Qwen3-8B`（基于 `node-llama-cpp`），断网、零外部 API 依赖即可完成全链路结构化取证与问答。
- **云端旗舰 API 引擎**：前端右上角支持一键切换 `DeepSeek`、`OpenAI`、`阿里云百炼 (Qwen)`、`OpenRouter` 等标准接口（API Key 仅驻留当前页面内存，关闭即销毁，且服务端内置私钥/敏感信息外发拦截）。

---

## 三、工程目录结构

```text
.
├── README.md                          # 项目架构与核心亮点说明
├── docs/images/                       # 界面预览截图
└── lab/
    ├── package.json                   # 前后端构建与测试脚本
    ├── src/
    │   ├── App.tsx                    # 渐进式披露盯盘矩阵、AI 推理面板与实时追问交互
    │   ├── OrbitScene.tsx             # 暗金三维椭圆星轨动态监测画布
    │   ├── TrajectoryFlow.tsx         # SVG 贝塞尔升级影响传递流向图
    │   ├── Settings.tsx               # 本地离线模型 / 云端 API 引擎切换面板
    │   └── sentinel.css               # 界面主题与响应式样式（支持至 360px 窄屏）
    ├── server/
    │   ├── start.mjs                  # 只读本地 HTTP 服务与同源安全头防护
    │   ├── assessor.mjs               # 多步工具调度 Agent、英文原文精读、防幻觉与实时追问引擎
    │   ├── chains.mjs                 # 语义版本切片、7 链基线、实时 GitHub Atom 与多链 RPC 采集
    │   ├── vendors.mjs                # ZAN & Chainstack 官方状态核验与 14+ 主流公链目录同步
    │   ├── patrol.mjs                 # 北京时间每日定时自动巡检调度器与日报汇总
    │   └── models.mjs                 # 本地 node-llama-cpp 与云端 Chat Completions 统一推理层
    └── tests/
        ├── chains.test.mjs            # 版本解析、跨版本差集、区块时钟与供应商目录单测
        ├── assessor.test.mjs          # Agent 工具循环、安全护栏、防幻觉过滤与追问问答单测
        ├── patrol-and-custom.test.mjs # 零代码新链注册、SSRF 拦截与全链自动巡检单测
        └── browser.mjs                # Playwright 无头 Chrome 端到端回归与多视口测试
```

---

## 四、快速启动与测试

### 1. 环境要求
- `Node.js >= 22`
- 如需使用本机离线 GGUF 模型推理：Apple Silicon Mac（M1/M2/M3/M4）及 `Python 3`；如直接连接云端 API（DeepSeek / OpenAI / 百炼 Qwen），任意操作系统均可运行。

### 2. 安装依赖与构建启动
```bash
cd lab
npm install

# （可选）首次在 Apple Silicon Mac 上启用本地离线 Qwen3-0.6B 模型时执行：
cd .local && npm install && python3 fetch-model.py && cd ..

# 构建前端并启动服务（默认监听 http://127.0.0.1:4196/）
npm run build
npm start
```

### 3. 运行自动化测试
```bash
cd lab
npm run build                  # TypeScript 严格类型检查 + Vite 生产构建
npm test                       # 运行 11 项核心单元与安全边界测试
node tests/browser.mjs         # 运行无头 Chrome 界面与响应式端到端回归（加 LOCAL=1 启用本机离线模型全链路实测）
```

---

## 五、安全与合规边界

- **严格只读运行**：系统仅读取公开 GitHub Release、公开区块链 RPC 高度及 `ZAN / Chainstack` 官方状态接口，不接触任何钱包私钥或助记词，不自动修改生产网关路由或充提开关。
- **本机同源隔离与敏感词拦截**：服务端强制校验 `127.0.0.1` 本机 `Origin` 与 `CSP` 响应头，并在输入层自动拦截疑似私钥、哈希密钥与个人隐私文本外发。
