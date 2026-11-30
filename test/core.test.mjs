import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceTask,
  clampText,
  collectDeliverables,
  dailyCount,
  detectSupervisionSignals,
  digestEvents,
  GRANT_LIMITS,
  grantRemainingMs,
  isAbsoluteDir,
  isApproved,
  isGrantActive,
  migrateStore,
  normalizeCreateRequest,
  normalizeDispatchRequest,
  normalizePermissionRequest,
  normalizeSupervise,
  pendingApprovalsFromEvents,
  permissionGrantSummary,
  promptDigest,
  rateLimitRemaining,
  relayText,
  resolveDailyLimit,
  resolveSession,
  STORE_VERSION,
  supervisionSummary,
  taskPromptText,
  taskReportText,
  taskSummary,
  threadId,
  titleFromEvents,
  unreadTotal,
  validateSend,
} from '../lib/core.mjs'

const msgEvent = (seq, type, text, time = 1_700_000_000_000 + seq) => ({
  seq,
  type,
  time,
  data: type.endsWith('/message')
    ? { message: { role: type.startsWith('user') ? 'user' : 'assistant', content: [{ type: 'text', text }] } }
    : { name: text },
})

test('threadId 与方向无关', () => {
  assert.equal(threadId('a', 'b'), threadId('b', 'a'))
  assert.equal(threadId('a', 'a'), 'a::a')
})

test('relayText 带来源标记，且明确不是用户本人', () => {
  const text = relayText({ senderLabel: '会话 abc123', senderId: 'session-1', text: '帮我看下' })
  assert.match(text, /会话 abc123/)
  assert.match(text, /session-1/)
  assert.match(text, /不是用户本人/)
  assert.match(text, /帮我看下/)
})

test('clampText 超长截断并标注', () => {
  assert.equal(clampText('短', 10), '短')
  const long = clampText('x'.repeat(50), 10)
  assert.ok(long.length <= 12)
  assert.match(long, /…$/)
})

test('digestEvents 只取对话文本与工具名，跳过无关事件', () => {
  const events = [
    { seq: 1, type: 'turn/start', time: 1, data: {} },
    msgEvent(2, 'user/message', '你好'),
    msgEvent(3, 'assistant/message', '在的'),
    msgEvent(4, 'tool/call', 'pwsh'),
    { seq: 5, type: 'step/start', time: 5, data: {} },
  ]
  const digest = digestEvents(events, { limit: 10, maxChars: 1000 })
  assert.deepEqual(digest.lines.map((l) => l.role), ['user', 'assistant', 'tool'])
  assert.equal(digest.lines[0].text, '你好')
  assert.equal(digest.truncated, false)
})

test('digestEvents 遵守条数上限并标 truncated', () => {
  const events = [1, 2, 3, 4, 5].map((n) => msgEvent(n, 'user/message', `第${n}条`))
  const digest = digestEvents(events, { limit: 2, maxChars: 1000 })
  assert.equal(digest.lines.length, 2)
  assert.deepEqual(digest.lines.map((l) => l.text), ['第4条', '第5条'])
  assert.equal(digest.truncated, true)
})

test('digestEvents 遵守字符预算', () => {
  const events = [1, 2, 3].map((n) => msgEvent(n, 'user/message', 'y'.repeat(40)))
  const digest = digestEvents(events, { limit: 10, maxChars: 45 })
  assert.ok(digest.lines.length < 3)
  assert.equal(digest.truncated, true)
})

test('digestEvents 支持按关键词过滤命中行', () => {
  const events = [msgEvent(1, 'user/message', '无关'), msgEvent(2, 'user/message', '找 LoRA 文件')]
  const digest = digestEvents(events, { limit: 10, maxChars: 1000, query: 'lora' })
  assert.equal(digest.lines.length, 1)
  assert.match(digest.lines[0].text, /LoRA/)
})

test('收件箱里还没被消费的消息也要能被读到（inbox/spliced）', () => {
  const events = [{
    seq: 9,
    type: 'agent/inbox/spliced',
    time: 1_700_000_000_009,
    data: { inserted: [{ role: 'user', content: [{ type: 'text', text: '[会话互通] 来自「A」的对等会话消息' }] }] },
  }]
  const digest = digestEvents(events, { limit: 10, maxChars: 1000, query: '会话互通' })
  assert.equal(digest.lines.length, 1)
  assert.equal(digest.lines[0].role, 'inbox')
  assert.match(digest.lines[0].text, /对等会话消息/)
})

test('resolveSession 支持完整 id、前缀与唯一标题', () => {
  const rows = [
    { id: 'session-aaa111', title: '星穹铁道' },
    { id: 'session-bbb222', title: '桥接验证' },
  ]
  assert.equal(resolveSession('session-bbb222', rows).id, 'session-bbb222')
  assert.equal(resolveSession('aaa', rows).id, 'session-aaa111')
  assert.equal(resolveSession('星穹', rows).id, 'session-aaa111')
  assert.equal(resolveSession('zzz', rows).error, 'not-found')
})

test('resolveSession 前缀撞车时报 ambiguous', () => {
  const rows = [{ id: 'session-abc1' }, { id: 'session-abc2' }]
  assert.equal(resolveSession('abc', rows).error, 'ambiguous')
})

test('rateLimitRemaining 按时间窗统计，超限归零', () => {
  const now = 1_700_000_000_000
  const records = [
    { ts: now - 1000 },
    { ts: now - 2000 },
    { ts: now - 3_600_000 },
  ]
  assert.equal(rateLimitRemaining(records, now, 5, 3_600_000), 2)
  assert.equal(rateLimitRemaining([...records, { ts: now - 10 }, { ts: now - 20 }, { ts: now - 30 }], now, 5, 3_600_000), 0)
})

test('titleFromEvents 取最后一条 session/title', () => {
  const events = [
    { seq: 1, type: 'turn/start', time: 1, data: {} },
    { seq: 2, type: 'session/title', time: 2, data: { title: '旧标题' } },
    { seq: 3, type: 'session/title', time: 3, data: { title: '新标题' } },
  ]
  assert.equal(titleFromEvents(events), '新标题')
  assert.equal(titleFromEvents([]), '')
  assert.equal(titleFromEvents([{ seq: 1, type: 'turn/start', data: {} }]), '')
})

test('pendingApprovalsFromEvents 只返回没有对应 decided 的 asked', () => {
  const events = [
    { seq: 1, type: 'approval/asked', time: 1, data: { id: 'a', toolName: 'pwsh' } },
    { seq: 2, type: 'approval/decided', time: 2, data: { id: 'a', outcome: 'allowed-once' } },
    { seq: 3, type: 'approval/asked', time: 3, data: { id: 'b', toolName: 'write' } },
  ]
  const open = pendingApprovalsFromEvents(events)
  assert.equal(open.length, 1)
  assert.equal(open[0].id, 'b')
  assert.equal(open[0].toolName, 'write')
  assert.deepEqual(pendingApprovalsFromEvents([]), [])
})

test('validateSend 拦空正文、超长、发给自己', () => {
  const base = { from: 'session-a', to: 'session-b', text: 'hi', byteLimit: 100 }
  assert.equal(validateSend(base).ok, true)
  assert.equal(validateSend({ ...base, text: '   ' }).ok, false)
  assert.equal(validateSend({ ...base, text: 'x'.repeat(101) }).ok, false)
  assert.equal(validateSend({ ...base, to: 'session-a' }).ok, false)
  assert.match(validateSend({ ...base, text: '' }).error, /不能为空/)
  assert.match(validateSend({ ...base, to: 'session-a' }).error, /自己/)
})

test('unreadTotal 只算未读，支持按会话限定', () => {
  const messages = [
    { to: 'a', status: 'read' },
    { to: 'a', status: 'delivered' },
    { to: 'b', status: 'queued' },
  ]
  assert.equal(unreadTotal(messages), 2)
  assert.equal(unreadTotal(messages, 'a'), 1)
  assert.equal(unreadTotal([], 'a'), 0)
})

test('validateSend 校验 replyTo 必须是已有消息 id', () => {
  const messages = [{ id: 'msg-1', from: 'a', to: 'b' }]
  const base = { from: 'a', to: 'b', text: 'hi', byteLimit: 100 }
  assert.equal(validateSend({ ...base, replyTo: 'msg-1' }, messages).ok, true)
  assert.equal(validateSend({ ...base, replyTo: 'msg-nope' }, messages).ok, false)
  assert.match(validateSend({ ...base, replyTo: 'msg-nope' }, messages).error, /找不到被回复/)
})

test('panel.js 里不能有空模板字符串（PowerShell -replace 会吃掉 ${...}）', () => {
  const source = readFileSync(new URL('../panel.js', import.meta.url), 'utf8')
  const emptyTemplates = source.match(/`\s*`/g) ?? []
  assert.deepEqual(emptyTemplates, [], `发现空模板：${emptyTemplates.join(',')}`)
})

test('panel.js 的搜索过滤确实用到 title/id 与消息正文', () => {
  const source = readFileSync(new URL('../panel.js', import.meta.url), 'utf8')
  assert.match(source, /\$\{row\.title\} \$\{row\.id\}/)
  assert.match(source, /\$\{m\.text\} \$\{m\.from\} \$\{m\.to\}/)
})


// ---- 监督：选项收敛 -------------------------------------------------

test('supervise：不传就是 null（= 不监督）', () => {
  assert.equal(normalizeSupervise(undefined), null)
  assert.equal(normalizeSupervise(false), null)
})

test('supervise：默认 report，不打断', () => {
  const s = normalizeSupervise({})
  assert.equal(s.mode, 'report')
  assert.equal(s.onOutsideWrite, 'log')
  assert.equal(s.reportEveryMs, 5 * 60 * 1000)
})

test('supervise：guard 模式把越界写入升级为 cancel', () => {
  assert.equal(normalizeSupervise({ mode: 'guard' }).onOutsideWrite, 'cancel')
  assert.equal(
    normalizeSupervise({ mode: 'guard', onOutsideWrite: 'log' }).onOutsideWrite,
    'log',
  )
})

test('supervise：非法 mode / 负数间隔都回落到默认', () => {
  const s = normalizeSupervise({ mode: '乱写', reportEveryMs: -5, deadlineMs: 0 })
  assert.equal(s.mode, 'report')
  assert.equal(s.reportEveryMs, 5 * 60 * 1000)
  assert.equal(s.deadlineMs, 30 * 60 * 1000)
})

test('supervise：cancelOn 只保留字符串', () => {
  const s = normalizeSupervise({ mode: 'guard', cancelOn: ['delete', 42, null] })
  assert.deepEqual(s.cancelOn, ['delete'])
})

// ---- 监督：信号检测 ------------------------------------------------

test('detect：抓到审批请求并推进游标', () => {
  const events = [
    { type: 'tool/call', data: { name: 'pwsh', args: '{}' } },
    { type: 'approval/requested', data: { toolName: 'pwsh' } },
  ]
  const r = detectSupervisionSignals(events, 0)
  assert.equal(r.approvals.length, 1)
  assert.equal(r.approvals[0].toolName, 'pwsh')
  assert.equal(r.nextCursor, 2)
})

test('detect：只处理游标之后的新事件', () => {
  const events = [
    { type: 'approval/requested', data: { toolName: 'a' } },
    { type: 'tool/call', data: { name: 'pwsh', args: '{}' } },
  ]
  const r = detectSupervisionSignals(events, 1)
  assert.equal(r.approvals.length, 0)
  assert.equal(r.progress.newEvents, 1)
})

test('detect：turn/end 标记结束', () => {
  assert.equal(detectSupervisionSignals([{ type: 'turn/end' }], 0).turnEnded, true)
})

test('detect：工作区外写入会被记录，工作区内不记', () => {
  const cwd = 'C:\\work\\proj'
  const outside = detectSupervisionSignals([
    { type: 'tool/call', data: { name: 'write', args: { path: 'C:\\Users\\ruoy\\Desktop\\a.txt' } } },
  ], 0, { cwd })
  assert.equal(outside.outsideWrites.length, 1)
  assert.match(outside.outsideWrites[0].path, /Desktop/)

  const inside = detectSupervisionSignals([
    { type: 'tool/call', data: { name: 'write', args: { path: 'C:\\work\\proj\\src\\a.txt' } } },
  ], 0, { cwd })
  assert.equal(inside.outsideWrites.length, 0)
})

test('detect：只读工具不算越界写入', () => {
  const r = detectSupervisionSignals([
    { type: 'tool/call', data: { name: 'read', args: { path: 'C:\\Users\\ruoy\\Desktop\\a.txt' } } },
  ], 0, { cwd: 'C:\\work\\proj' })
  assert.equal(r.outsideWrites.length, 0)
})

test('supervisionSummary 给出可读的一行', () => {
  const now = 1_000_000
  const line = supervisionSummary(
    { id: 'sup-1', to: 'session-abcdefgh', options: { mode: 'report' }, startedAt: now - 90_000, status: 'active' },
    now,
  )
  assert.match(line, /sup-1/)
  assert.match(line, /1m30s/)
  assert.match(line, /report/)
})

// ---- 打包一致性（2026-11-25 事故回归） -------------------------------------
// 事故：为了发 npm 把包名从 dsh-session-bus 改成 @ruoy/dsh-session-bus，
// 但 panel.js 里 __ModuleLoader__.load({ id }) 没跟着改——宿主按包名认模块，
// id 对不上就静默不挂载：npm 上那一版所有人装了都没有面板，且没有任何报错。
test('panel.js 的模块 id 必须与 package.json 的 name 完全一致', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const panel = readFileSync(new URL('../panel.js', import.meta.url), 'utf8')
  const match = /__ModuleLoader__\.load\(\s*\{[^}]*?\bid:\s*'([^']+)'/.exec(panel)
  assert.ok(match, 'panel.js 里找不到 __ModuleLoader__.load({ id })')
  assert.equal(match[1], manifest.name,
    `模块 id (${match[1]}) 与包名 (${manifest.name}) 不一致：宿主不会挂载这个客户端半边`)
})

test('package.json 声明了客户端入口，且文件存在', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const client = manifest.dsh?.client
  assert.ok(client, 'package.json 缺少 dsh.client（浏览器半边不会被下发）')
  // 入口既可能是字符串（"./panel.js"），也可能是 exports 条件对象（{ default: "./panel.js" }）。
  const rawEntry = client.entry ?? manifest.exports?.['./client']
  const entry = typeof rawEntry === 'string' ? rawEntry : rawEntry?.default
  assert.ok(entry, 'dsh.client 没有可用入口')
  const rel = String(entry).replace(/^\.\//, '')
  assert.doesNotThrow(() => readFileSync(new URL(`../${rel}`, import.meta.url)),
    `客户端入口 ${rel} 不存在`)
})

// 事故 2（2026-11-29）：包名为了发 npm 加了 scope，但 cordis.patch.yml 里
// `name:` 还是旧包名 dsh-session-bus → 宿主按 patch 行去加载，找不到包；
// 表现为「宿主 API 正常、客户端半边完全不出现」，且没有任何报错。
test('cordis.patch.yml 的行 name 必须等于 package.json 的 name', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const names = [...patch.matchAll(/^\s*name:\s*['"]?([^'"\s]+)['"]?\s*$/gm)].map((m) => m[1])
  assert.ok(names.length > 0, 'cordis.patch.yml 里找不到 name 行')
  for (const n of names) {
    assert.equal(n, manifest.name,
      `patch 行 name (${n}) 与包名 (${manifest.name}) 不一致：宿主会去加载一个不存在的包`)
  }
})

// 事故 3（2026-11-29）：改 panel.js 时少了一个右括号，node --check 报错，
// 但当时的测试全绿（测试只做正则检查，不解析源码）→ 坏版本差点被发布。
// 用 vm.Script 做纯语法校验：不执行代码，不依赖 window/React。
// 只校验 panel.js：它是**脚本**（浏览器半边，直接挂 window），可以用 vm.Script 解析；
// index.js 是 ESM（有 import 语句），vm.Script 不支持 ESM，需要 --experimental-vm-modules，
// 而它每次加载都会真正执行（测试里没有宿主 ctx），所以不在这里重复解析。
test('panel.js 语法可解析（不执行）', async () => {
  const { Script } = await import('node:vm')
  const src = readFileSync(new URL('../panel.js', import.meta.url), 'utf8')
  assert.doesNotThrow(() => new Script(src, { filename: 'panel.js' }), 'panel.js 语法错误')
})

// ---- S1：库结构迁移（P9）--------------------------------------------
// 教训：没有 version 迁移，之后每次改结构都要人工收拾旧库；写坏更糟——所以不认识就退空库。
test('migrateStore：v1 旧库升到 v2，并补齐 tasks/creates/settings', () => {
  const legacy = { version: 1, messages: [{ id: 'm1' }], audit: [{ ts: 1 }], titles: { a: 'b' }, supervisions: [] }
  const store = migrateStore(legacy)
  assert.equal(store.version, STORE_VERSION)
  assert.deepEqual(store.messages, [{ id: 'm1' }])
  assert.deepEqual(store.titles, { a: 'b' })
  assert.deepEqual(store.tasks, [])
  assert.deepEqual(store.creates, [])
  assert.deepEqual(store.settings, {})
  assert.deepEqual(store.grants, [])
})

test('migrateStore：v2 库升到 v3 时补 grants，已有数据原样保留', () => {
  const v2 = { version: 2, messages: [], audit: [], tasks: [{ id: 't1' }], creates: [{ ts: 1 }], settings: { createEnabled: true } }
  const store = migrateStore(v2)
  assert.equal(store.version, STORE_VERSION)
  assert.deepEqual(store.tasks, [{ id: 't1' }])
  assert.deepEqual(store.grants, [])
})

test('migrateStore：缺 version 的库按 v1 处理，不丢消息', () => {
  const store = migrateStore({ messages: [], audit: [] })
  assert.equal(store.version, STORE_VERSION)
  assert.deepEqual(store.tasks, [])
})

test('migrateStore：比本程序新的库 / 坏结构一律返回 null（不写坏别人的文件）', () => {
  assert.equal(migrateStore({ version: STORE_VERSION + 1, messages: [], audit: [] }), null)
  assert.equal(migrateStore({ version: 2, audit: [] }), null)
  assert.equal(migrateStore(null), null)
  assert.equal(migrateStore([1, 2, 3]), null)
})

test('dailyCount：只算本地时区今天，昨天的记录不占额度', () => {
  const now = new Date(2026, 10, 29, 12, 0, 0).getTime()
  const yesterday = new Date(2026, 10, 28, 23, 59, 0).getTime()
  const today = new Date(2026, 10, 29, 0, 1, 0).getTime()
  assert.equal(dailyCount([{ ts: yesterday }, { ts: today }, { ts: now }], now), 2)
  assert.equal(dailyCount([], now), 0)
  assert.equal(dailyCount(undefined, now), 0)
})

test('resolveDailyLimit：运行时覆盖优先，落空回配置，超范围夹紧', () => {
  assert.equal(resolveDailyLimit({}, 5), 5)
  assert.equal(resolveDailyLimit({ createDailyLimit: 2 }, 5), 2)
  assert.equal(resolveDailyLimit({ createDailyLimit: 999 }, 5), 50)
  assert.equal(resolveDailyLimit({ createDailyLimit: 0 }, 5), 5)
  assert.equal(resolveDailyLimit({ createDailyLimit: 'x' }, 5), 5)
  assert.equal(resolveDailyLimit(undefined, undefined), 5)
})

// ---- S1：sessions_create 的参数收敛 ----------------------------------
test('normalizeCreateRequest：prompt 必填且去空白', () => {
  assert.match(normalizeCreateRequest({}).error, /prompt 必填/)
  assert.match(normalizeCreateRequest({ prompt: '   ' }).error, /prompt 必填/)
  assert.equal(normalizeCreateRequest({ prompt: '  跑测试并汇报  ' }).value.prompt, '跑测试并汇报')
})

test('normalizeCreateRequest：cwd 不传时继承发起方工作目录', () => {
  const value = normalizeCreateRequest({ prompt: 'x' }, { defaultCwd: 'C:\\work' }).value
  assert.equal(value.cwd, 'C:\\work')
  assert.equal(normalizeCreateRequest({ prompt: 'x', cwd: 'D:\\other' }, { defaultCwd: 'C:\\work' }).value.cwd, 'D:\\other')
})

test('normalizeCreateRequest：provider/model 必须成对，推理等级依附于它们', () => {
  assert.match(normalizeCreateRequest({ prompt: 'x', provider: 'p' }).error, /成对/)
  assert.match(normalizeCreateRequest({ prompt: 'x', model: 'm' }).error, /成对/)
  assert.match(normalizeCreateRequest({ prompt: 'x', reasoningEffort: 'max' }).error, /配套|provider/)
  const ok = normalizeCreateRequest({ prompt: 'x', provider: 'p', model: 'm', reasoningEffort: 'max' }).value
  assert.deepEqual([ok.provider, ok.model, ok.reasoningEffort], ['p', 'm', 'max'])
})

test('normalizeCreateRequest：budget 上下限收敛，非法值直接报错', () => {
  const low = normalizeCreateRequest({ prompt: 'x', budget: { maxMs: 1000 } }).value.budget
  assert.equal(low.maxMs, 60_000)
  const high = normalizeCreateRequest({ prompt: 'x', budget: { maxCalls: 9999 } }).value.budget
  assert.equal(high.maxCalls, 500)
  assert.match(normalizeCreateRequest({ prompt: 'x', budget: { maxMs: -1 } }).error, /正数/)
  assert.match(normalizeCreateRequest({ prompt: 'x', budget: 'nope' }).error, /对象/)
  assert.equal(normalizeCreateRequest({ prompt: 'x' }).value.budget, undefined)
})

test('normalizeCreateRequest：标题截断到上限', () => {
  const value = normalizeCreateRequest({ prompt: 'x', title: 't'.repeat(300) }).value
  assert.equal(value.title.length, 120)
})

// ---- S1：首条任务正文与回执 -----------------------------------------
test('taskPromptText：带任务号、发起方，且明确「不是用户本人实时说的」', () => {
  const text = taskPromptText({ taskId: 'task-abc', senderLabel: '会话 1234', senderId: 'session-1', prompt: '把日志整理一下' })
  assert.match(text, /task-abc/)
  assert.match(text, /会话 1234/)
  assert.match(text, /session-1/)
  assert.match(text, /不是用户在聊天窗口里直接对你说的/)
  assert.match(text, /把日志整理一下/)
})

test('taskReportText：状态用中文标签，带上最后一句与回收提示', () => {
  const task = { id: 'task-1', status: 'failed', createdAt: 0, targetSessionId: 'session-abcdefgh', note: '没动静', reclaimable: true }
  const text = taskReportText(task, 120_000)
  assert.match(text, /task-1/)
  assert.match(text, /失败（可回收）/)
  assert.match(text, /没动静/)
  assert.match(text, /2 分钟/)
  assert.match(taskReportText({ ...task, status: 'waiting-approval' }, 0), /授权请求/)
})

test('taskSummary：一行能看出状态与目标', () => {
  const line = taskSummary({ id: 'task-1', title: '整理日志', status: 'running', targetSessionId: 'session-abcdefgh', createdAt: 0 }, 90_000)
  assert.match(line, /task-1/)
  assert.match(line, /整理日志/)
  assert.match(line, /running/)
  assert.match(line, /1m/)
})

// ---- S1：状态机 advanceTask（纯函数）---------------------------------
const baseTask = (patch = {}) => ({
  id: 'task-1',
  kind: 'create',
  status: 'queued',
  createdAt: 0,
  targetSessionId: 'session-child',
  reportToSessionId: 'session-parent',
  cursor: 0,
  eventCount: 0,
  started: false,
  ...patch,
})

const say = (text) => ({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } })
// 目标会话里出现「带本任务号」的那条用户消息 = 我们派的活真的被消费了
const ownMsg = (taskId, text = '干这个') => ({
  type: 'user/message',
  data: { message: { role: 'user', content: [{ type: 'text', text: `【会话总线·派活】任务 ${taskId} ${text}` }] } },
})

test('advanceTask：看到「带任务号的用户消息」就从 queued 变 running，不改入参', () => {
  const task = baseTask()
  const frozen = Object.freeze({ ...task })
  const result = advanceTask(frozen, { now: 1000, live: true, events: [ownMsg('task-1')] })
  assert.equal(result.task.status, 'running')
  assert.equal(result.task.started, true)
  assert.equal(result.changed, true)
  assert.equal(result.report, null)
  assert.equal(task.status, 'queued')
})

test('advanceTask：turn/end 直接 done，并带出最后一句结论', () => {
  const task = baseTask({ status: 'running', started: true, startedAt: 0 })
  const events = [ownMsg('task-1'), { type: 'turn/start' }, say('改完了，两个文件'), { type: 'turn/end' }]
  const result = advanceTask(task, { now: 60_000, live: true, events })
  assert.equal(result.task.status, 'done')
  assert.equal(result.task.lastText, '改完了，两个文件')
  assert.match(result.report, /已完成/)
  assert.match(result.report, /改完了，两个文件/)
})

test('advanceTask：目标空闲时消息只以「收件箱插入」出现，也要能认出来（真机踩过）', () => {
  const task = baseTask({ createdAt: 0 })
  const events = [
    {
      type: 'agent/inbox/spliced',
      data: { inserted: [{ role: 'user', content: [{ type: 'text', text: `【会话总线·派活】任务 ${task.id} 干活` }] }] },
    },
    say('received'),
    { type: 'turn/end' },
  ]
  const result = advanceTask(task, { now: 10_000, live: true, events })
  assert.equal(result.task.status, 'done')
  assert.equal(result.task.lastText, 'received')
})

test('advanceTask：游标已经越过完成事件时（旧逻辑漏判）也要能补判完成', () => {
  const events = [ownMsg('task-1'), say('做完了'), { type: 'turn/end' }]
  const task = baseTask({ cursor: 3, started: false })
  const result = advanceTask(task, { now: 1000, live: true, events })
  assert.equal(result.task.status, 'done')
  assert.equal(result.task.lastText, '做完了')
})

test('advanceTask：重发后用最后一次出现的那条消息判定开始', () => {
  const events = [
    ownMsg('task-1', '第一次'),
    say('第一次失败'),
    { type: 'turn/end' },
    ownMsg('task-1', '重发'),
    say('这次成了'),
    { type: 'turn/end' },
  ]
  const task = baseTask({ cursor: 3, retries: 1 })
  const result = advanceTask(task, { now: 1000, live: true, events })
  assert.equal(result.task.status, 'done')
  assert.equal(result.task.lastText, '这次成了')
})

test('advanceTask：派给「正在忙」的会话时，别人那一轮的 turn/end 不能把我们的任务判完成', () => {
  const task = baseTask({ createdAt: 0 })
  // 目标会话自己那一轮刚好结束，但我们那条消息还没被消费
  const events = [{ type: 'turn/start' }, say('它自己在干别的'), { type: 'turn/end' }]
  const result = advanceTask(task, { now: 5_000, live: true, events })
  assert.equal(result.task.status, 'queued')
  assert.equal(result.task.started, false)
  assert.equal(result.report, null)
})

test('advanceTask：收工具调用次数与产物（供预算与回执用）', () => {
  const task = baseTask({ status: 'running', started: true, startedAt: 0 })
  const events = [
    ownMsg('task-1'),
    { type: 'tool/call', data: { name: 'write', arguments: JSON.stringify({ path: 'D:\\out\\a.png' }) } },
    { type: 'tool/call', data: { name: 'write', arguments: JSON.stringify({ path: 'D:\\out\\a.png' }) } },
    { type: 'tool/call', data: { name: 'pwsh', arguments: '{"command":"ls"}' } },
  ]
  const result = advanceTask(task, { now: 10_000, live: true, events })
  assert.equal(result.task.calls, 3)                       // 三次 tool/call 全算（预算按总调用数）
  assert.deepEqual(result.task.deliverables, [{ tool: 'write', path: 'D:\\out\\a.png' }])
})

test('advanceTask：卡在授权时变 waiting-approval，且同一笔只报一次', () => {
  const task = baseTask({ status: 'running', started: true, startedAt: 0 })
  const events = [ownMsg('task-1'), { type: 'approval/asked', data: { id: 'ap-1', toolName: 'pwsh' } }]
  const first = advanceTask(task, { now: 10_000, live: true, events })
  assert.equal(first.task.status, 'waiting-approval')
  assert.match(first.report, /授权请求/)
  assert.deepEqual(first.task.notifiedApprovals, ['ap-1'])
  const second = advanceTask(first.task, { now: 20_000, live: true, events })
  assert.equal(second.report, null)
})

test('advanceTask：授权被决定后回到 running', () => {
  const task = baseTask({ status: 'waiting-approval', started: true, startedAt: 0 })
  const events = [
    ownMsg('task-1'),
    { type: 'approval/asked', data: { id: 'ap-1', toolName: 'pwsh' } },
    { type: 'approval/decided', data: { id: 'ap-1' } },
  ]
  const result = advanceTask(task, { now: 30_000, live: true, events })
  assert.equal(result.task.status, 'running')
  assert.equal(result.changed, true)
})

test('advanceTask：派出去 N 分钟还没被消费就判失败并可回收', () => {
  const task = baseTask({ createdAt: 0 })
  const result = advanceTask(task, { now: 301_000, live: true, events: [], firstMessageTimeoutMs: 300_000 })
  assert.equal(result.task.status, 'failed')
  assert.equal(result.task.reclaimable, true)
  assert.match(result.task.note, /还没被目标会话消费/)
  assert.match(result.report, /失败（可回收）/)
})

test('advanceTask：超过预算标记 timeout', () => {
  const task = baseTask({ status: 'running', started: true, startedAt: 0, budget: { maxMs: 60_000 } })
  const result = advanceTask(task, { now: 90_000, live: true, events: [] })
  assert.equal(result.task.status, 'timeout')
  assert.match(result.report, /超时/)
})

test('advanceTask：工具调用超过 maxCalls 也算超时（预算硬闸）', () => {
  const task = baseTask({ status: 'running', started: true, startedAt: 0, budget: { maxCalls: 1 } })
  const events = [
    ownMsg('task-1'),
    { type: 'tool/call', data: { name: 'pwsh', arguments: '{}' } },
    { type: 'tool/call', data: { name: 'pwsh', arguments: '{}' } },
  ]
  const result = advanceTask(task, { now: 10_000, live: true, events })
  assert.equal(result.task.status, 'timeout')
  assert.match(result.task.note, /超过预算/)
})

test('advanceTask：终态不再推进', () => {
  const done = baseTask({ status: 'done' })
  const result = advanceTask(done, { now: 10 ** 12, live: false, events: [] })
  assert.equal(result.task.status, 'done')
  assert.equal(result.changed, false)
  assert.equal(result.report, null)
})

// ---- S2：派活参数 / 去重指纹 / 产物 --------------------------------
test('normalizeDispatchRequest：to 与 prompt 必填', () => {
  assert.match(normalizeDispatchRequest({}).error, /to 必填/)
  assert.match(normalizeDispatchRequest({ to: 'abc' }).error, /prompt 必填/)
  const ok = normalizeDispatchRequest({ to: 'abc', prompt: '  跑测试  ' }).value
  assert.deepEqual([ok.to, ok.prompt, ok.wake, ok.budget], ['abc', '跑测试', true, undefined])
  assert.equal(normalizeDispatchRequest({ to: 'abc', prompt: 'x', wake: false }).value.wake, false)
})

test('promptDigest：同样的文本同指纹，不同文本不一样', () => {
  assert.equal(promptDigest('跑测试'), promptDigest('跑测试'))
  assert.notEqual(promptDigest('跑测试'), promptDigest('跑测试 '))
  assert.match(promptDigest('x'), /^[0-9a-f]{8}$/)
})

test('collectDeliverables：只认写入类工具、去重、带工具名', () => {
  const events = [
    { type: 'tool/call', data: { name: 'read', arguments: '{"path":"D:\\\\in\\\\a.txt"}' } },
    { type: 'tool/call', data: { name: 'write', arguments: '{"path":"D:\\\\out\\\\b.png"}' } },
    { type: 'tool/call', data: { name: 'write', arguments: '{"path":"D:\\\\out\\\\b.png"}' } },
  ]
  const found = collectDeliverables(events)
  assert.equal(found.length, 1)
  assert.match(found[0].path, /b\.png/)
  assert.equal(found[0].tool, 'write')
})

test('taskReportText：回执里带上产物清单与调用次数', () => {
  const text = taskReportText({
    id: 'task-1',
    status: 'done',
    createdAt: 0,
    targetSessionId: 'session-abcdefgh',
    deliverables: [{ tool: 'write', path: 'D:\\out\\b.png' }],
    calls: 7,
  }, 0)
  assert.match(text, /产出（1）/)
  assert.match(text, /D:\\out\\b\.png/)
  assert.match(text, /工具调用：7 次/)
})

// ---- S1：inject 只能是确定存在的核心服务 -----------------------------
// 事故（2026-11-29）：inject 里写了 rc.5 不存在的服务，整个客户端半边静默不加载。
// 宿主半边同理：新能力用的可选服务（sessionController / llm / workspaceRegistry …）必须走 ctx.get()，
// 不能进 inject —— 缺一个就整块失败，且不报错。
test('index.js 的 inject 不包含 S1 用到的可选服务', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  const match = /export const inject = \[([^\]]*)\]/.exec(source)
  assert.ok(match, '找不到 export const inject')
  const injected = match[1].split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
  for (const optional of ['sessionController', 'agentPresets', 'agentLoop', 'llm', 'workspaceRegistry', 'sessionPersistence', 'sessionTitle']) {
    assert.ok(!injected.includes(optional), `${optional} 必须用 ctx.get() 读，不能写进 inject`)
  }
  for (const required of ['tools', 'sessions', 'agents']) {
    assert.ok(injected.includes(required), `inject 少了必需的 ${required}`)
  }
})

// ---- S1：工具确实注册了 ---------------------------------------------
test('index.js 注册了 sessions_create / sessions_tasks / sessions_dispatch / sessions_permission', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  for (const name of ['sessions_create', 'sessions_tasks', 'sessions_dispatch', 'sessions_permission']) {
    assert.ok(source.includes(`name: '${name}'`), `index.js 没有注册 ${name}`)
  }
  // 默认关：DEFAULTS 里 createEnabled 必须是 false（用户没显式开之前不许自己建会话）
  assert.match(source, /createEnabled: false/)
})

// ---- S1-附加：权限申请（三档）--------------------------------------
test('normalizePermissionRequest：action 白名单，默认 list', () => {
  assert.deepEqual(normalizePermissionRequest({}).value, { action: 'list' })
  assert.match(normalizePermissionRequest({ action: 'sudo' }).error, /action 只能是/)
})

test('normalizePermissionRequest：只要动手就必须带 why', () => {
  for (const action of ['grant-dir', 'grant-ask', 'revoke', 'confirm']) {
    assert.match(normalizePermissionRequest({ action }).error, /why 必填/, `${action} 应该要求 why`)
  }
  assert.equal(normalizePermissionRequest({ action: 'confirm', why: 'x' }).error, undefined)
})

test('normalizePermissionRequest：grant-dir 的目录必须绝对、TTL 夹在 1..120', () => {
  const base = { action: 'grant-dir', session: 'abc', why: '要写这个目录' }
  assert.match(normalizePermissionRequest({ ...base, dir: 'relative\\path' }).error, /绝对路径/)
  const ok = normalizePermissionRequest({ ...base, dir: 'D:\\work\\out' })
  assert.equal(ok.value.dir, 'D:\\work\\out')
  assert.equal(ok.value.ttlMinutes, 30)
  assert.equal(normalizePermissionRequest({ ...base, dir: 'D:\\x', ttlMinutes: 999 }).value.ttlMinutes, 120)
  assert.equal(normalizePermissionRequest({ ...base, dir: 'D:\\x', ttlMinutes: -1 }).error !== undefined, true)
})

test('normalizePermissionRequest：grant-* 要 session，revoke 要 id', () => {
  assert.match(normalizePermissionRequest({ action: 'grant-ask', why: 'x' }).error, /需要 session/)
  assert.match(normalizePermissionRequest({ action: 'revoke', why: 'x' }).error, /需要 id/)
  assert.equal(normalizePermissionRequest({ action: 'revoke', why: 'x', id: 'grant-1' }).value.grantId, 'grant-1')
})

test('isAbsoluteDir：认盘符 / UNC / POSIX，拒相对路径与空值', () => {
  assert.equal(isAbsoluteDir('C:\\a'), true)
  assert.equal(isAbsoluteDir('d:/a/b'), true)
  assert.equal(isAbsoluteDir('\\\\server\\share'), true)
  assert.equal(isAbsoluteDir('/usr/local'), true)
  assert.equal(isAbsoluteDir('a\\b'), false)
  assert.equal(isAbsoluteDir(''), false)
})

test('normalizePermissionRequest：policy / enforce-ask 不需要 why（只读与收紧）', () => {
  assert.deepEqual(normalizePermissionRequest({ action: 'policy' }).value, { action: 'policy', session: '' })
  assert.equal(normalizePermissionRequest({ action: 'enforce-ask' }).value.scope, 'self')
  assert.equal(normalizePermissionRequest({ action: 'enforce-ask', scope: 'all' }).value.scope, 'all')
  assert.equal(normalizePermissionRequest({ action: 'enforce-ask', scope: '乱写' }).value.scope, 'self')
})

test('index.js：pin-ask 只把 never 拉回 ask，默认开启且间隔可配', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /pinAsk: true/)            // 默认就开着（用户要求"一直保持 ask"）
  assert.match(source, /function pinAskTick\(/)
  assert.match(source, /current !== 'never'/)     // 只动 never，别的策略不碰
  assert.match(source, /approval\.setPolicy\(agent, 'ask'\)/)
  assert.match(source, /pinAskIntervalMs: 4000/)
})

test('index.js：enforce-ask 只把策略往 ask 收，不会设成 never', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /action === 'enforce-ask'/)
  assert.match(source, /approval\.setPolicy\(agent, 'ask'\)/)
  assert.ok(!/setPolicy\(agent, 'never'\)/.test(source), '不许把审批策略设成 never')
})

test('isApproved：只有 allowed-once 算批准（rejected/cancelled/unavailable 一律不算）', () => {
  assert.equal(isApproved('allowed-once'), true)
  for (const outcome of ['rejected', 'cancelled', 'unavailable', undefined, 'allowed-always']) {
    assert.equal(isApproved(outcome), false, `${outcome} 不应被当成批准`)
  }
})

test('授权到期判定与摘要：TTL 到了就不算 active，长期授权不过期', () => {
  const now = 1_000_000
  const ttl = { id: 'grant-1', kind: 'dir', sessionId: 'session-abcdefgh', dir: 'D:\\x', status: 'active', expiresAt: now + 60_000 }
  assert.equal(isGrantActive(ttl, now), true)
  assert.equal(grantRemainingMs(ttl, now), 60_000)
  assert.equal(isGrantActive(ttl, now + 60_000), false)
  const forever = { id: 'grant-2', kind: 'ask', sessionId: 's', policy: 'ask', status: 'active' }
  assert.equal(isGrantActive(forever, now + 10 ** 9), true)
  assert.equal(grantRemainingMs(forever, now), null)
  assert.match(permissionGrantSummary(ttl, now), /目录授权/)
  assert.match(permissionGrantSummary(ttl, now), /剩 1 分钟/)
  assert.match(permissionGrantSummary({ ...ttl, status: 'revoked' }, now), /revoked/)
})

test('index.js：面板版本握手（panel-ping 路由 + state 回显）', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /path: '\/dsh-session-bus\/api\/panel-ping'/)
  assert.match(source, /panelVersion/)
  const panel = readFileSync(new URL('../panel.js', import.meta.url), 'utf8')
  assert.match(panel, /const PANEL_VERSION = '/)
  assert.match(panel, /PANEL_PING_ROUTE/)
  assert.match(panel, /setInterval\(ping, 60000\)/)
})

test('index.js：sessions_permission 真的走宿主审批，且不自己改沙箱模式', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(source, /name: 'sessions_permission'/)
  // 必须调用宿主 approval.request（插件不代批）
  assert.match(source, /approval\.request\(\{/)
  // 目录授权走 registerWritableRoot
  assert.match(source, /registerWritableRoot\(/)
  // 只要 outcome 不是 allowed-once 就必须当没批准
  assert.match(source, /allowed-once/)
  // 不许出现「自动批准」或把策略设成 never 的写死逻辑
  assert.ok(!/setPolicy\([^)]*'never'/.test(source), '不能把审批策略设成 never（等于自己关掉审批）')
})
