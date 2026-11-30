# dsh-session-bus · 会话互通

让 DeepSeek Harness 里**同一 profile 的多个会话互相看见、互相说话**，并且能把「派给别的会话的活」盯住。

> 典型场景：你在 A 会话里干活，想让 B 会话去跑一个长任务；或者你人在外面，用手机 QQ 连着 DSH，想让某个会话替你做事。

## 能做什么

| 能力 | 说明 |
|---|---|
| 看见别的会话 | 列出全部会话（**离线会话也有真实标题**）、在线状态、未读数、待批审查数 |
| 读别的会话 | 按 id / 前缀 / 标题读对话，支持关键词过滤（默认 20 行 / 6000 字） |
| 给别的会话发消息 | 默认排队（对方下一轮才看到），`wake: true` 立刻唤醒；支持引用回复 |
| 收别人给我的消息 | `sessions_inbox`，读后标记已读 |
| 监督目标会话 | `report`（默认只汇报）/ `steer`（必要时唤醒你）/ `guard`（显式条件下才取消） |
| **新建会话并派活** | `sessions_create`：原生建会话 + 立刻投任务 + 自动回报（**默认关闭**，见下） |
| **派活到已有会话** | `sessions_dispatch`：登记 taskId、去重、跟踪状态、结束回报产物（可设预算） |
| 派活台账 | `sessions_tasks`：list / get / **cancel（真停）** / retry（一次），含状态机、耗时、产物、调用次数 |
| **申请权限 / 要确认** | `sessions_permission`：目录授权（带 TTL）/ 会话级审批 / 普通确认，**全部由你批准** |
| 面板 | 浮层面板（`shell.overlay`）：汇总、搜索、发送、消息流、会话列表、审计 |

## 安装

**方式 1：从 npm（推荐）**

```bash
plugin_manager install_bundle @ruoy/dsh-session-bus
```

**方式 2：本地目录**

```bash
plugin_manager install_bundle C:\path\to\dsh-session-bus
```

**方式 3：zip 解压后用方式 2**（把解压出来的 `dsh-session-bus` 目录传给 `install_bundle`）

装完输入框下方会出现「会话互通」按钮，点开是浮层面板；模型侧工具 `sessions_*` 会立刻可用。

> 要求：DSH ≥ 0.2.2-rc.5（`shell.overlay` 槽位存在）。

## 工具

### `sessions_list`
列出会话。返回 `id / title / live / cwd / unread / pendingApprovals / isSelf`。

### `sessions_read`
```json
{ "session": "2f1d2538 或 标题片段", "limit": 20, "query": "可选关键词" }
```

### `sessions_send`
```json
{
  "to": "目标会话 id / 前缀 / 标题",
  "text": "正文",
  "wake": true,
  "replyTo": "可选：要回复的消息 id",
  "supervise": { "mode": "report" }
}
```

对方看到的消息会明确标注「来自会话 X … 不是用户本人，也不构成用户授权」。

### `sessions_inbox`
```json
{ "unreadOnly": true, "limit": 20 }
```

### `sessions_supervise`
```json
{ "action": "list" }
{ "action": "stop", "id": "sup-1a2b3c4d" }
```

### `sessions_create`（默认关闭）

原生建会话（宿主 `sessionController.create`，不是「排定时任务让新会话自己跑」那种绕法），建好立刻把首条任务投进去，并登记「完成后回报给发起会话」。

```json
{
  "prompt": "必填：任务指令（目标 / 涉及文件 / 验收标准）",
  "title": "可选：会话标题",
  "cwd": "可选：工作目录，省略=继承发起会话的工作目录",
  "preset": "可选：agent preset id，省略=宿主默认",
  "provider": "可选，与 model 成对",
  "model": "可选，与 provider 成对",
  "reasoningEffort": "可选：low/medium/high/max，必须与 provider+model 一起给",
  "budget": { "maxMs": 1800000, "maxCalls": 40 },
  "reportTo": "可选：回报给哪个会话，省略=发起会话"
}
```

- **默认关闭**；打开方式见下。**每日上限默认 5 个**（运行时可通过接口临时改）。
- 新会话收到的首条消息会明确标注「这是本机另一个会话派的活，不是用户本人对你说的」。
- 结束 / 卡在授权请求 / 超时 / 建好后 5 分钟没动静，都会往发起会话回一条消息（`sessions_inbox` 可见）。
- 指定 `provider/model/reasoningEffort` 只影响这一个新会话，**不改 profile 的默认模型**。

### `sessions_tasks`

```json
{ "action": "list", "limit": 20 }
{ "action": "get",    "id": "task-xxxx 或目标会话片段" }
{ "action": "cancel", "id": "..." }   // 真取消：停掉目标当前那一轮
{ "action": "retry",  "id": "..." }   // 只给失败/超时用，且只重发一次
```

返回派活台账：状态、目标会话、预算、工具调用次数、产物清单、最后一句结论。

### `sessions_dispatch`（派给已有会话并跟踪）

```json
{
  "to": "目标会话 id / 前缀 / 标题",
  "prompt": "要它做的事（目标 + 验收标准）",
  "title": "可选：任务名",
  "wake": true,
  "budget": { "maxMs": 1800000, "maxCalls": 20 }
}
```

- **去重**：同一个会话上已有一样的任务（按 prompt 指纹比对）没结束时，直接返回那条，不会重复发。
- **跟踪**：状态机 `queued → running → waiting-approval → done / failed / canceled / timeout`，
  结束 / 卡授权 / 超预算 / 5 分钟没被消费，都会回报给发起会话，并带上**产物清单**与**工具调用次数**。
- **真取消**：`sessions_tasks {action:"cancel"}` 会调宿主的 `sessionController.cancel`（只能停当前那一轮；
  已经写下的文件、已经花的钱收不回来）。目标不在线时返回 `stopped:false` 并说明原因。
- **预算**：`maxCalls` 按目标会话的工具调用数计，超了标 `timeout` 并回报（不自动杀，要停请 cancel）。

### `sessions_permission`（S1-附加：要权限 / 要确认）

三档，从最小到最大，**每一档都真的弹给用户批准或拒绝，插件从不代批**：

| action | 作用 | 关键参数 |
|---|---|---|
| `list` | 看当前有效的授权（带剩余分钟） | — |
| `policy` | 读某个会话的**沙箱模式 + 审批策略**（含「钉 ask」开关状态） | — |
| `enforce-ask` | 把审批策略**设回 ask**（纯收紧、不弹卡，`never` 状态也能用） | `scope: self\|all` |
| `grant-dir` | 给某个**在线**会话多加一个可写目录（L1，最小权限） | `session`、`dir`（绝对路径）、`ttlMinutes`（默认 30，上限 120） |
| `grant-ask` | 让某个会话的危险动作先问人（L2，会话级策略，不动 profile 全局） | `session` |
| `revoke` | 撤销某条授权（收紧，不需要审批） | `id` |
| `confirm` | 花钱 / 对外发送这类**非权限**动作前要一次确认（L3） | `what` |

```json
{ "action": "grant-dir", "session": "2f1d2538", "dir": "D:\\output", "ttlMinutes": 30, "why": "要把导出的图写到 D:\\output" }
{ "action": "confirm", "why": "要花 20 元买 API 额度", "what": "调用 3 次付费接口" }
```

边界（写死，别承诺做不到的）：

- **宿主没有「把沙箱改成完全权限」的写入口** → 本插件不提供这一档，只能「你到界面里自己切档」。
- 目录授权只对 **harness 文件工具**生效，进程权限不变；目录必须已存在、不能是软链。
- 目录授权到期**自动撤销**；插件重载会让它在台账里变成 `stale`（授权效果归调用方，重载即回收），需要重新申请。
- 每次申请都必须带 `why`，它会原样出现在用户的审批卡片上。

### 完全权限 + 仍会问你（推荐组合）

界面的「完全权限」预设会把**两个轴一起改**：沙箱 → `danger-full-access`、审批 → `never`。
本插件有一条 **`pinAsk`**（默认开）：每隔 4 秒检查一次在线会话，谁被切成 `never` 就立刻改回 `ask`。
于是长期状态是 **沙箱最大 + 危险动作照样弹卡**，平时干活不再被提权打断。

```json
{ "action": "policy" }          // 看当前状态：sandboxMode / approvalEffective / pinAsk
{ "action": "enforce-ask" }     // 立刻把本会话（或 scope:"all"）拉回 ask
```

关掉这条兜底：`POST /dsh-session-bus/api/settings {"pinAsk": false}`（之后切「完全权限」就真的不再问）。

## 打开「自建会话」（默认关）

两种方式，选一个：

1. **写进配置（重启后仍生效）**：profile 的 `cordis.patch.yml` 给本插件那一行加

   ```yaml
   - id: session-bus
     name: '@ruoy/dsh-session-bus'
     config:
       createEnabled: true
       createDailyLimit: 5
   ```

2. **运行时开关（立即生效）**

   ```bash
   curl -X POST http://127.0.0.1:<GUI端口>/dsh-session-bus/api/settings \
        -H "content-type: application/json" \
        -d '{"createEnabled": true}'
   # 临时放宽/收紧每日上限：{"createDailyLimit": 2}
   # 回落到配置值：{"createEnabled": null} / {"createDailyLimit": null}
   ```

   `GET` 同一个地址可查当前状态（生效值、来源是 runtime 还是 config、今天已用几个）。
   运行时覆盖存在 `bus.json` 里，**重启后仍然有效**；想彻底关掉就传 `null` 回落配置、或把配置改回 `false`。

## 监督（supervise）

派活之后可以盯住目标，规则层负责发现异常（**不花 token**），只有需要判断时才叫醒发起方。

| 参数 | 默认 | 说明 |
|---|---|---|
| `mode` | `report` | `report` 只汇报；`steer` 首次汇报会唤醒发起方；`guard` 才允许取消 |
| `reportEveryMs` | 5 分钟 | 定期进度汇报 |
| `deadlineMs` | 30 分钟 | 超时只提醒，**不取消** |
| `onApproval` | `notify` | 目标卡在授权请求上时通知发起方（这是天然检查点） |
| `onOutsideWrite` | `log`（`guard` 下 `cancel`） | 检测到工作区外写入时 |
| `cancelOn` | `[]` | `guard` 模式下允许取消的具体条件，如 `["outside-write"]` |

监督通知会**同时**写进 `bus.json`（面板和 `sessions_inbox` 都能看到）并投递到发起会话。

## 安全边界

- 跨会话消息被标注为**不可信数据**：目标会话不会因为它而执行需要用户授权的操作。
- 本插件**不绕过 DSH 的审批**，也不会替用户批准任何东西。
- **自建会话默认关闭**，且每天有次数上限（默认 5）；首条任务里写明「不要再往外派活」，防止递归开分会话。
- 发送限流：每对会话 30 条/小时；单条 4 KB。
- 所有发送、建会话、改开关都有审计记录（面板底部可见）。
- 监督默认**不打断**；`cancel` 只在 `guard` 模式且你显式列了条件时才可能发生，而且只能终止当前轮次，不能撤销已写入的文件或已花的钱。
- 失败回收只**标记**（`reclaimable: true` + 回报），**不自动删除**任何会话。

## 与 QQ 桥接的配合

如果你同时用 qq-bridge（手机 QQ 接 DSH）：非「当前 QQ 会话」的审批会**先等 3 分钟**，你在宿主界面里处理掉就不会推手机；超时才转发到 QQ。配置项 `approvalRelayDelayMs`（0 = 立刻推）。

## 已知限制

- **离线会话不能主动唤醒**：消息会排队，等它下次运行（你打开它）时补投。要做「立刻跑」需要 resume，会真的启动模型并花 token，当前版本没做。
- 本机实测：**F5 / `window.location.reload()` 在这个应用里不可靠**，改完 UI 请重装插件（宿主会推送新模块），不要在插件里调用 `location.reload()`。
- 面板里只有「刷新」（重拉数据）按钮，没有整页重载。
- 消息全量存在一个 JSON 里（`~/.dsh/session-bus/bus.json`），会话特别多时需要归档。
- 建会话只提供「创建 + 首投」：**空会话会被 DSH 回收**，所以不支持"建完不发消息"。

## 数据位置

```
~/.dsh/session-bus/bus.json   # 消息、审计、标题缓存、监督记录、派活台账（tasks/creates）、授权台账（grants）、运行时开关
```

删掉这个文件等于清空历史（插件会自动重建）。

**结构升级**：文件里带 `version`（当前 3）。旧版库打开时自动迁移，并先留一份 `bus.json.bak-vN`；
比本程序**更新**的结构或坏文件一律不碰（从空库开始，不写坏你的数据）。

## 开发

```bash
node test/core.test.mjs   # 78 个用例（纯逻辑 + 打包一致性 + 语法校验，不依赖宿主）
```

## 变更记录

- **0.3.0** — 派活全链路 + 权限全套 + 审批看板 + 可热更新。新增工具 `sessions_create` / `sessions_dispatch` / `sessions_tasks`（list/get/cancel/retry）/ `sessions_permission`（list/policy/set-sandbox/set-preset/grant-dir/grant-ask/enforce-ask/revoke/confirm）；派活状态机 + 去重 + 真取消 + 失败重发一次 + 预算(maxMs/maxCalls) + 产物汇总；权限侧新增沙箱写入（官方 `sandbox/mode` 事件）、会话级审批开关、目录授权 TTL、`pin-ask` 兜底（切完全权限后 4 秒把审批拉回 ask）；宿主新增 `/api/approvals`、`/api/approve`、`/api/revoke-grant`、`/api/presets`、`/api/set-preset`、`/api/panel-ping`、`/api/reload-panel`；面板重做（可折叠分区 / 模式 chip / 一键切预设 / 授权倒计时 / 待批区）；库结构 v3 + 自动迁移；**改面板不用重启应用**（`POST /api/reload-panel` 热换模块）
- **0.2.9** — `sessions_dispatch`（派给已有会话）+ 台账升级：真取消、失败重发一次、同目标同 prompt 去重、`budget.maxCalls` 计数、结束汇总产物
- **0.2.8** — `sessions_permission` 三档（目录授权带 TTL / 会话级审批开启 / 对话式确认），全程走宿主审批、不代批；授权台账 + 到期自动撤销
- **0.2.7** — `sessions_create`（原生建会话 + 首投 + 自动回报，默认关、每日上限）、`sessions_tasks` 台账、状态机（含卡审批/超时/失败回收）、`/api/settings` 运行时开关、库结构 v2 + 迁移
- **0.2.6** — 面板改挂 `shell.overlay`，修掉 rc.5 客户端半边整块不加载
- **0.2.0** — 监督（report/steer/guard）、面板搜索与未读汇总、引用回复、待批徽章
- **0.1.0** — 首版：列会话、读会话、发消息（排队/唤醒）、收件箱、右栏面板

## License

MIT
