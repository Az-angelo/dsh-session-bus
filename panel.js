// 会话互通 · 浏览器半边：右栏「会话互通」标签页 + 编辑器上方的一个入口按钮。
// 纯 JS + React.createElement（模板不允许 JSX，也不允许 import 宿主组件）。
window.__ModuleLoader__.load({
  // ⚠️ 必须与 package.json 的 name 完全一致：改包名（例如为了发 npm 加 scope）时
  // 这里不改，客户端半边会静默不挂载（2026-11-25 踩过：面板和按钮整晚消失）。
  id: '@ruoy/dsh-session-bus',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const KIND = 'session-bus'
    const STATE_ROUTE = '/dsh-session-bus/api/state'
    const SEND_ROUTE = '/dsh-session-bus/api/send'
    const APPROVALS_ROUTE = '/dsh-session-bus/api/approvals'
    const APPROVE_ROUTE = '/dsh-session-bus/api/approve'
    const REVOKE_ROUTE = '/dsh-session-bus/api/revoke-grant'
    const SET_PRESET_ROUTE = '/dsh-session-bus/api/set-preset'
    const CREATE_ROUTE = '/dsh-session-bus/api/create-session'
    const PANEL_PING_ROUTE = '/dsh-session-bus/api/panel-ping'
    // 改客户端代码时把这里一起改：宿主 /api/state 的 panelVersion 会回显它，
    // 用来确认「Ctrl+R 之后到底加载的是不是新面板」。
    const PANEL_VERSION = '0.3.7'

    /** 往宿主上报一条诊断（用 panel-ping 的 notice 字段，宿主侧 /api/state.panelNotices 可见）。 */
    function reportNotice(text) {
      try {
        return fetch(PANEL_PING_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version: PANEL_VERSION, notice: String(text ?? '').slice(0, 380) }),
        }).catch(() => {})
      } catch {
        return Promise.resolve()
      }
    }

    const DICT = {
      zh: {
        open: '会话互通',
        sessions: '会话',
        messages: '消息',
        audit: '审计',
        empty: '还没有消息往来。',
        unread: '未读',
        live: '在线',
        offline: '离线',
        self: '本会话',
        loading: '加载中…',
        error: '读取失败',
        sendTo: '发给',
        send: '发送',
        sending: '发送中…',
        placeholder: '给这个会话发一条消息…',
        sent: '已发送',
        pick: '先点上面任一会话选为目标',
        pendingApproval: '待批授权',
        search: '搜索会话或消息…',
        unreadTotal: '未读',
        replyTo: '回复',
        approvals: '待批（需要你点）',
        grants: '授权（到期自动撤销）',
        allow: '允许',
        deny: '拒绝',
        revokeGrant: '撤销',
        jump: '去那个会话',
        bridgeOff: '面板没开时审批直接按默认处理（fail closed）',
        approveFailed: '提交失败',
        noApprovals: '现在没有待批的审批。',
        noGrants: '现在没有生效的授权。',
      },
      en: {
        open: 'Session bus',
        sessions: 'Sessions',
        messages: 'Messages',
        audit: 'Audit',
        empty: 'No traffic yet.',
        unread: 'unread',
        live: 'live',
        offline: 'offline',
        self: 'this session',
        loading: 'Loading…',
        error: 'Failed to load',
        sendTo: 'To',
        send: 'Send',
        sending: 'Sending…',
        placeholder: 'Send a message to this session…',
        sent: 'Sent',
        pick: 'Pick a session above first',
        pendingApproval: 'pending approval',
        search: 'Search sessions or messages…',
        unreadTotal: 'unread',
        replyTo: 'reply',
        approvals: 'Pending approvals',
        grants: 'Grants (auto-revoke on expiry)',
        allow: 'Allow',
        deny: 'Deny',
        revokeGrant: 'Revoke',
        jump: 'Open session',
        bridgeOff: 'With the panel closed, approvals fall back to the default answerer',
        approveFailed: 'Submit failed',
        noApprovals: 'No pending approvals.',
        noGrants: 'No active grants.',
      },
    }

    let lang = 'zh'
    try {
      const html = String(document?.documentElement?.lang ?? '').toLowerCase()
      const nav = String(globalThis.navigator?.language ?? '').toLowerCase()
      const pick = html || nav
      lang = pick.startsWith('en') ? 'en' : 'zh'
    } catch {
      lang = 'zh'
    }
    const t = (key) => DICT[lang][key] ?? key

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '10px 12px',
        height: '100%',
        overflow: 'auto',
        color: 'var(--dsw-alias-label-primary, #e6e6e6)',
        fontSize: '12px',
        lineHeight: 1.5,
      },
      sectionTitle: {
        fontSize: '11px',
        letterSpacing: '.04em',
        textTransform: 'uppercase',
        color: 'var(--dsw-alias-label-secondary, #a0a0a0)',
        margin: '4px 0 2px',
      },
      // —— 可折叠分区（长面板的核心：默认只展开真正需要的两块）——
      section: {
        border: '1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
        borderRadius: '10px',
        background: 'var(--dsw-alias-bg-layer-1, rgba(128,128,128,.04))',
        overflow: 'hidden',
      },
      sectionHead: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '7px 10px',
        cursor: 'pointer',
        userSelect: 'none',
        borderBottom: '1px solid transparent',
      },
      sectionHeadOpen: {
        borderBottomColor: 'var(--dsw-alias-border-l1, rgba(128,128,128,.18))',
      },
      sectionTitleText: { flex: '1 1 auto', fontSize: '12px', fontWeight: 600 },
      sectionCount: {
        fontSize: '10px',
        padding: '1px 6px',
        borderRadius: '999px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.16))',
        color: 'var(--dsw-alias-label-secondary, #a0a0a0)',
      },
      chevron: { fontSize: '10px', color: 'var(--dsw-alias-label-secondary, #a0a0a0)' },
      sectionBody: { padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '8px' },
      scrollBox: { maxHeight: '36vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' },
      chips: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
      chip: {
        fontSize: '10px',
        padding: '2px 8px',
        borderRadius: '999px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,.16))',
        color: 'var(--dsw-alias-label-secondary, #a0a0a0)',
      },
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '5px 7px',
        borderRadius: '6px',
        background: 'var(--dsw-alias-bg-layer-1, #232323)',
        // 刻意不画边框：任何 border/outline 都可能被宿主的原生 button 外观覆盖成深色描边。
        // 行的可点击性靠底色 + hover 光标表达，选中靠更亮的底色与左侧细色条。
        border: '0 none',
        outline: '0 none',
        appearance: 'none',
        WebkitAppearance: 'none',
        boxShadow: 'none',
        cursor: 'pointer',
        textAlign: 'left',
        color: 'inherit',
        font: 'inherit',
        width: '100%',
        WebkitTapHighlightColor: 'transparent',
      },
      rowActive: {
        background: 'var(--dsw-alias-bg-layer-2, #2c2c2c)',
        boxShadow: 'inset 2px 0 0 var(--dsw-alias-brand-primary, #4c8dff)',
      },
      name: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      dot: { width: '7px', height: '7px', borderRadius: '50%', flex: '0 0 auto' },
      badge: {
        flex: '0 0 auto',
        minWidth: '16px',
        textAlign: 'center',
        padding: '0 5px',
        borderRadius: '8px',
        background: 'var(--dsw-alias-brand-primary, #4c8dff)',
        color: 'var(--dsw-alias-bg-base, #1b1b1b)',
        fontSize: '10px',
      },
      warn: {
        flex: '0 0 auto',
        padding: '0 4px',
        borderRadius: '4px',
        background: 'var(--dsw-alias-state-warn-primary, #d9a521)',
        color: 'var(--dsw-alias-bg-base, #1b1b1b)',
        fontSize: '10px',
      },
      meta: { color: 'var(--dsw-alias-label-secondary, #a0a0a0)', fontSize: '11px' },
      summaryRow: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
      },
      summaryButtons: { display: 'flex', gap: '6px', flex: '0 0 auto' },
      tinyButton: {
        cursor: 'pointer',
        fontSize: '11px',
        padding: '1px 6px',
        borderRadius: '4px',
        border: '0 none',
        background: 'var(--dsw-alias-bg-layer-2, #2c2c2c)',
        color: 'var(--dsw-alias-label-secondary, #a0a0a0)',
        userSelect: 'none',
      },
      msg: {
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        padding: '6px 8px',
        borderRadius: '6px',
        background: 'var(--dsw-alias-bg-layer-2, #2c2c2c)',
        border: '1px solid var(--dsw-alias-border-l1, #3a3a3a)',
      },
      msgText: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      search: {
        width: '100%',
        boxSizing: 'border-box',
        height: '26px',
        padding: '0 8px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l1, #3a3a3a)',
        background: 'var(--dsw-alias-bg-layer-1, #232323)',
        color: 'var(--dsw-alias-label-primary, #e6e6e6)',
        font: 'inherit',
      },
      composer: { display: 'flex', flexDirection: 'column', gap: '6px' },
      input: {
        width: '100%',
        boxSizing: 'border-box',
        minHeight: '52px',
        resize: 'vertical',
        padding: '6px 8px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l1, #3a3a3a)',
        background: 'var(--dsw-alias-bg-layer-1, #232323)',
        color: 'var(--dsw-alias-label-primary, #e6e6e6)',
        font: 'inherit',
      },
      sendRow: { display: 'flex', alignItems: 'center', gap: '8px' },
      button: {
        height: '26px',
        padding: '0 12px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-brand-primary, #4c8dff)',
        background: 'var(--dsw-alias-brand-primary, #4c8dff)',
        color: 'var(--dsw-alias-bg-base, #1b1b1b)',
        font: 'inherit',
        cursor: 'pointer',
      },
      buttonDisabled: { opacity: '.5', cursor: 'not-allowed' },
      error: { color: 'var(--dsw-alias-state-error-primary, #e5484d)', fontSize: '11px' },
      trigger: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        height: '26px',
        padding: '0 10px',
        borderRadius: '999px',
        border: '1px solid var(--dsw-alias-border-l1, #3a3a3a)',
        background: 'var(--dsw-alias-bg-layer-1, #232323)',
        color: 'var(--dsw-alias-label-secondary, #a0a0a0)',
        fontSize: '12px',
        cursor: 'pointer',
      },
    }

    function useBusState(sessionId, reloadToken) {
      const [state, setState] = React.useState({ loading: true, error: null, data: null })
      React.useEffect(() => {
        let alive = true
        const controller = new AbortController()
        const load = async () => {
          try {
            // 浮层槽（root scope）不会注入 sessionId，此时取全量即可——
            // 路由本身允许不带 session 参数（返回全部会话 + 汇总）。
            const url = sessionId
              ? `${STATE_ROUTE}?session=${encodeURIComponent(sessionId)}`
              : STATE_ROUTE
            const response = await fetch(url, {
              credentials: 'same-origin',
              signal: controller.signal,
            })
            const body = await response.json()
            if (!alive) return
            setState(body.ok ? { loading: false, error: null, data: body } : { loading: false, error: body.error ?? t('error'), data: null })
          } catch (error) {
            if (!alive || controller.signal.aborted) return
            setState((prev) => ({ ...prev, loading: false, error: String(error?.message ?? error) }))
          }
        }
        void load()
        const timer = setInterval(load, 3000)
        return () => {
          alive = false
          controller.abort()
          clearInterval(timer)
        }
      }, [sessionId, reloadToken])
      return state
    }

    // 跨会话审批看板：轮询宿主侧的「挂起的审批」。这个请求同时是心跳——
    // 面板关掉就不再轮询，宿主就不会为我们挂起任何审批（原有 fail-closed 行为不变）。
    function useBusApprovals(reloadToken) {
      const [state, setState] = React.useState({ pending: [], bridge: false, error: null })
      React.useEffect(() => {
        let alive = true
        const controller = new AbortController()
        const load = async () => {
          try {
            const response = await fetch(APPROVALS_ROUTE, { credentials: 'same-origin', signal: controller.signal })
            const body = await response.json()
            if (!alive) return
            setState({ pending: Array.isArray(body.pending) ? body.pending : [], bridge: body.bridge === true, error: body.ok ? null : (body.error ?? t('error')) })
          } catch (error) {
            if (!alive || controller.signal.aborted) return
            setState((prev) => ({ ...prev, error: String(error?.message ?? error) }))
          }
        }
        void load()
        const timer = setInterval(load, 3000)
        return () => {
          alive = false
          controller.abort()
          clearInterval(timer)
        }
      }, [reloadToken])
      return state
    }

    function formatTime(ts) {
      if (!ts) return ''
      try {
        return new Date(ts).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour12: false })
      } catch {
        return ''
      }
    }

    function BusPanel(props) {
      const sessionId = props.sessionId
      const [reloadToken, setReloadToken] = React.useState(0)
      const { loading, error, data } = useBusState(sessionId, reloadToken)
      const approvals = useBusApprovals(reloadToken)
      const [target, setTarget] = React.useState('')
      const [draft, setDraft] = React.useState('')
      const [sending, setSending] = React.useState(false)
      const [sendError, setSendError] = React.useState('')
      const [sentNote, setSentNote] = React.useState('')
      const [search, setSearch] = React.useState('')

      const sessions = data?.sessions ?? []
      const messages = (data?.messages ?? []).slice(-30).reverse()
      const audit = (data?.audit ?? []).slice(-8).reverse()
      const targetRow = sessions.find((row) => row.id === target)

      React.useEffect(() => {
        if (target) return
        const first = sessions.find((row) => !row.isSelf)
        if (first) setTarget(first.id)
      }, [sessions, target])

      const doSend = React.useCallback(async () => {
        if (!target) return
        const text = draft.trim()
        if (!text) {
          setSendError(t('send') + '：' + '内容不能为空')
          return
        }
        if (new TextEncoder().encode(text).length > 4096) {
          setSendError('消息过长（上限 4096 字节）')
          return
        }
        setSending(true)
        setSendError('')
        setSentNote('')
        try {
          const response = await fetch(SEND_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ from: sessionId, to: target, text }),
          })
          const body = await response.json()
          if (body.ok) {
            setDraft('')
            setSentNote(`${t('sent')} · ${body.status ?? ''}`)
            setReloadToken((n) => n + 1)
          } else {
            setSendError(body.error ?? t('error'))
          }
        } catch (sendFailure) {
          setSendError(String(sendFailure?.message ?? sendFailure))
        } finally {
          setSending(false)
        }
      }, [draft, sessionId, target])

      // 审批：允许 / 拒绝 → 宿主侧的 waterfall 句柄（不是 $events/result，那个要浏览器自己的 clientId）
      const doApprove = React.useCallback(async (id, decision) => {
        setSendError('')
        try {
          const response = await fetch(APPROVE_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id, decision }),
          })
          const body = await response.json()
          if (!body.ok) setSendError(`${t('approveFailed')}: ${body.error ?? ''}`)
          setReloadToken((n) => n + 1)
        } catch (failure) {
          setSendError(`${t('approveFailed')}: ${String(failure?.message ?? failure)}`)
        }
      }, [])

      const doRevoke = React.useCallback(async (id) => {
        setSendError('')
        try {
          const response = await fetch(REVOKE_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id }),
          })
          const body = await response.json()
          if (!body.ok) setSendError(body.error ?? t('error'))
          setReloadToken((n) => n + 1)
        } catch (failure) {
          setSendError(String(failure?.message ?? failure))
        }
      }, [])

      // 只看不动地跳到那个会话（宿主没把审批句柄交给面板时用这个）
      const jumpTo = React.useCallback((id) => {
        try {
          const workspace = busCtx?.get?.('uiWorkspace')
          if (workspace && typeof workspace.openSession === 'function') workspace.openSession(id)
        } catch (failure) {
          console.warn('session-bus: 打开会话失败', failure)
        }
      }, [])

      const needle = search.trim().toLowerCase()
      const sessionsShown = needle
        ? sessions.filter((row) => `${row.title} ${row.id}`.toLowerCase().includes(needle))
        : sessions
      const messagesShown = needle
        ? messages.filter((m) => `${m.text} ${m.from} ${m.to}`.toLowerCase().includes(needle))
        : messages

      const children = []
      if (loading) children.push(h('div', { key: 'loading', style: styles.meta }, t('loading')))
      if (error) children.push(h('div', { key: 'err', style: styles.error }, `${t('error')}: ${error}`))

      // 新建会话（原生创建，立刻是真会话，不是草稿）
      const [newTitle, setNewTitle] = React.useState('')
      const [newPrompt, setNewPrompt] = React.useState('')
      const [creating, setCreating] = React.useState(false)
      const doCreate = async () => {
        if (!sessionId) return
        setCreating(true)
        setSendError('')
        try {
          const response = await fetch(CREATE_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ from: sessionId, prompt: newPrompt.trim(), title: newTitle.trim() }),
          })
          const body = await response.json()
          if (!body.ok) setSendError(body.error ?? t('error'))
          else {
            setNewPrompt('')
            setNewTitle('')
            setReloadToken((n) => n + 1)
            if (body.sessionId) jumpTo(body.sessionId)
          }
        } catch (failure) {
          setSendError(String(failure?.message ?? failure))
        } finally {
          setCreating(false)
        }
      }

      // 顶部一行：几个关键计数做成 chip + 刷新按钮（不占高度）
      const pendingTotal = sessions.filter((row) => (row.pendingApprovals ?? 0) > 0).length
      const mode = data?.mode ?? null
      const presetOptions = Array.isArray(data?.presetOptions) ? data.presetOptions : []
      const doSetPreset = async (name) => {
        if (!sessionId) return
        setSendError('')
        try {
          const response = await fetch(SET_PRESET_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ session: sessionId, name }),
          })
          const body = await response.json()
          if (!body.ok) setSendError(body.error ?? t('error'))
          setReloadToken((n) => n + 1)
        } catch (failure) {
          setSendError(String(failure?.message ?? failure))
        }
      }
      const modeLabel = mode === null
        ? ''
        : `${mode.presetName ?? '自定义'}${mode.sandboxMode ? ` · ${mode.sandboxMode === 'danger-full-access' ? '全权限' : mode.sandboxMode === 'read-only' ? '只读' : '工作区'}` : ''}${mode.approvalPolicy === 'ask' ? ' · 会问' : mode.approvalPolicy === 'never' ? ' · 不问' : ''}`
      children.push(h('div', { key: 'summary', style: styles.summaryRow },
        h('span', { style: styles.chips },
          modeLabel ? h('span', { key: 'mode', style: { ...styles.chip, color: 'var(--dsw-alias-brand-primary, #4c7dff)' }, title: '当前会话：沙箱 / 审批 / 命中的预设' }, modeLabel) : null,
          h('span', { style: styles.chip }, `${t('unreadTotal')} ${data?.totalUnread ?? 0}`),
          h('span', { style: styles.chip }, `${t('sessions')} ${sessions.length}`),
          pendingTotal > 0 ? h('span', { style: { ...styles.chip, ...styles.warn } }, `⚠ ${pendingTotal}`) : null,
        ),
        // 只保留「刷新数据」：这个只是重新拉一次 /api/state，安全。
        // 绝对不要放 window.location.reload() —— 实测点了会让整个应用崩掉（21:00 那次），
        // 这也解释了为什么用户按 F5 感觉「没用」：F5 走的是同一条崩溃路径。
        h('span', { style: styles.summaryButtons },
          h('span', {
            style: styles.tinyButton,
            title: '重新拉取一次面板数据（不会重载页面，安全）',
            onClick: () => setReloadToken((n) => n + 1),
          }, '刷新'),
        ),
      ))
      // 新建会话（原生创建，立刻是真会话，不是草稿）
      if (sessionId) {
        children.push(h(Section, { key: 'sec-create', id: 'create', title: '新建会话', count: '' },
          h('input', {
            style: styles.search,
            value: newTitle,
            placeholder: '会话标题（可空）',
            onChange: (event) => setNewTitle(event.target.value),
          }),
          h('textarea', {
            style: styles.input,
            value: newPrompt,
            placeholder: '第一条任务（可空：不填就是建个空会话，切过去自己说话）',
            onChange: (event) => setNewPrompt(event.target.value),
          }),
          h('div', { style: styles.sendRow },
            h('button', {
              type: 'button',
              style: { ...styles.button, ...(creating ? styles.buttonDisabled : {}) },
              disabled: creating,
              onClick: () => { void doCreate() },
            }, creating ? '创建中…' : (newPrompt.trim() ? '创建并派活' : '只建空会话')),
          ),
        ))
      }

      // 一键切预设：不依赖那个只有三档的沙箱快关
      if (sessionId && presetOptions.length > 0) {
        children.push(h('div', { key: 'presets', style: styles.chips },
          h('span', { key: 'lb', style: styles.meta }, '权限：'),
          ...presetOptions.map((option) => h('button', {
            key: `pp-${option.name}`,
            type: 'button',
            title: option.description || option.name,
            onClick: () => { void doSetPreset(option.name) },
            style: option.label === mode?.presetName
              ? { ...styles.tinyButton, borderColor: 'var(--dsw-alias-brand-primary, #4c7dff)' }
              : styles.tinyButton,
          }, option.label || option.name)),
        ))
      }

      // 发送区（面板的核心能力：能发，而不只是看）
      children.push(h('div', { key: 'composer', style: styles.composer },
        h('div', { style: styles.meta },
          `${t('sendTo')}：` + (targetRow ? targetRow.title : t('pick')),
          targetRow && targetRow.pendingApprovals > 0
            ? h('span', { style: { ...styles.warn, marginLeft: '6px' } }, `${t('pendingApproval')} ${targetRow.pendingApprovals}`)
            : null),
        h('textarea', {
          style: styles.input,
          value: draft,
          placeholder: t('placeholder'),
          onChange: (event) => setDraft(event.target.value),
        }),
        h('div', { style: styles.sendRow },
          h('button', {
            type: 'button',
            style: { ...styles.button, ...(sending || !target || !draft.trim() ? styles.buttonDisabled : {}) },
            disabled: sending || !target || !draft.trim(),
            onClick: () => { void doSend() },
          }, sending ? t('sending') : t('send')),
          sentNote ? h('span', { style: styles.meta }, sentNote) : null,
          sendError ? h('span', { style: styles.error }, sendError) : null,
        ),
      ))

      // 待批：① 宿主挂起、面板可直接拍的 → 允许/拒绝；② 别的会话里在等、我们没句柄的 → 去那个会话
      const bridged = approvals.pending ?? []
      const waiting = sessions.filter((row) => (row.pendingApprovals ?? 0) > 0 && !bridged.some((item) => item.sessionId === row.id))
      const pendingCount = bridged.length + waiting.length
      if (pendingCount > 0) {
        const pendingRows = []
        for (const item of bridged) {
          pendingRows.push(h('div', { key: `ap-${item.id}`, style: styles.msg },
            h('div', { style: styles.meta }, `${item.sessionTitle || String(item.sessionId).slice(0, 8)} · ${item.toolName} · ${item.waitingMinutes}m`),
            h('div', { style: styles.msgText }, item.reason || item.en || ''),
            h('div', { style: styles.sendRow },
              h('button', { type: 'button', style: styles.tinyButton, onClick: () => { void doApprove(item.id, 'allow') } }, t('allow')),
              h('button', { type: 'button', style: styles.tinyButton, onClick: () => { void doApprove(item.id, 'deny') } }, t('deny')),
            ),
          ))
        }
        for (const row of waiting) {
          pendingRows.push(h('div', { key: `aw-${row.id}`, style: styles.msg },
            h('div', { style: styles.meta }, `${row.title} · ${t('pendingApproval')} ${row.pendingApprovals}`),
            h('div', { style: styles.sendRow },
              h('button', { type: 'button', style: styles.tinyButton, onClick: () => jumpTo(row.id) }, t('jump')),
            ),
          ))
        }
        children.push(h(Section, { key: 'sec-approvals', id: 'approvals', title: t('approvals'), count: pendingCount }, pendingRows))
      }

      // 授权台账：目录授权带倒计时，可直接撤销
      const grants = data?.grants ?? []
      if (grants.length > 0) {
        const grantRows = grants.map((grant) => {
          const remain = grant.remainingMinutes === null || grant.remainingMinutes === undefined ? '—' : `${grant.remainingMinutes}m`
          return h('div', { key: `g-${grant.id}`, style: styles.msg },
            h('div', { style: styles.meta },
              `${String(grant.sessionId).slice(0, 8)} · ${grant.kind} · ${remain}${grant.dir ? ` · ${grant.dir}` : ''}`),
            h('div', { style: styles.sendRow },
              h('button', { type: 'button', style: styles.tinyButton, onClick: () => { void doRevoke(grant.id) } }, t('revokeGrant')),
            ),
          )
        })
        children.push(h(Section, { key: 'sec-grants', id: 'grants', title: t('grants'), count: grants.length }, grantRows))
      }

      // 会话：面板最常用的一块，放在消息之前，自带滚动框
      const sessionRows = []
      for (const row of sessionsShown.slice(0, 40)) {
        const active = row.id === target
        // 用 div 而不是 button：button 自带浏览器默认边框，一旦某个 CSS token 没解析出来
        // 就会退回深色描边，看起来像「全被选中」。div + role=button 没有这个问题。
        sessionRows.push(h('div', {
          key: `s-${row.id}`,
          role: 'button',
          tabIndex: -1,
          title: row.cwd,
          onClick: () => setTarget(row.id),
          style: { ...styles.row, ...(active ? styles.rowActive : {}) },
        },
          h('span', {
            style: { ...styles.dot, background: row.live ? 'var(--dsw-alias-state-success-primary, #35c46a)' : 'var(--dsw-alias-state-idle-primary, #8a8a8a)' },
            title: row.live ? t('live') : t('offline'),
          }),
          h('span', { style: styles.name }, row.title + (row.isSelf ? ` · ${t('self')}` : '')),
          row.pendingApprovals > 0 ? h('span', { style: styles.warn }, `⚠${row.pendingApprovals}`) : null,
          row.unread > 0 ? h('span', { style: styles.badge }, String(row.unread)) : null,
        ))
      }
      if (sessionsShown.length > 40) {
        sessionRows.push(h('div', { key: 'more', style: styles.meta }, `…还有 ${sessionsShown.length - 40} 个（用搜索缩小）`))
      }
      children.push(h(Section, { key: 'sec-sessions', id: 'sessions', title: t('sessions'), count: sessionsShown.length },
        h('input', {
          key: 'search',
          style: styles.search,
          value: search,
          placeholder: t('search'),
          onChange: (event) => setSearch(event.target.value),
        }),
        h('div', { style: styles.scrollBox }, sessionRows)))

      // 消息：默认收起（面板里最长的东西）
      const messageRows = messages.length === 0
        ? [h('div', { key: 'empty', style: styles.meta }, t('empty'))]
        : messagesShown.map((message) => h('div', { key: message.id, style: styles.msg },
          h('div', { style: styles.meta },
            `${String(message.from).replace(/^session-/, '').slice(0, 8)} → ${String(message.to).replace(/^session-/, '').slice(0, 8)} · ${formatTime(message.ts)} · ${message.status}`),
          message.replyTo ? h('div', { style: styles.meta }, `↩ ${t('replyTo')} ${String(message.replyTo).slice(0, 14)}`) : null,
          h('div', { style: styles.msgText }, message.text),
        ))
      children.push(h(Section, { key: 'sec-messages', id: 'messages', title: t('messages'), count: messages.length },
        h('div', { style: styles.scrollBox }, messageRows)))

      // 审计：默认收起
      if (audit.length > 0) {
        const auditRows = audit.map((row) => h('div', { key: `a-${row.ts}-${row.action}`, style: styles.meta },
          `${formatTime(row.ts)} ${row.action} ${row.target ? String(row.target).replace(/^session-/, '').slice(0, 8) : ''}`))
        children.push(h(Section, { key: 'sec-audit', id: 'audit', title: t('audit'), count: audit.length }, auditRows))
      }

      return h('div', { style: styles.root }, children)
    }

    function OpenButton() {
      const [open, setOpen] = useBusOpen()
      const onClick = React.useCallback(() => {
        // 右栏服务存在时优先用右栏（老宿主），否则切浮层（rc.5+）。
        const right = busCtx?.get?.('sidebarRight')
        if (right && busCtx?.get?.('sidebarRightTabs')) {
          try {
            right.openTab(KIND)
            busCtx?.get?.('layout')?.openRightbar?.(true, false)
            return
          } catch (error) {
            console.warn('session-bus: 右栏打开失败，退回浮层', error)
          }
        }
        setOpen(!open)
      }, [open])
      return h('button', { type: 'button', style: styles.trigger, onClick, title: t('open') },
        h('span', { 'aria-hidden': true }, '⇄'),
        h('span', null, t('open')),
      )
    }

    let busCtx = null

    // ── 开合状态（模块级小 store）──────────────────────────────────────────
    // 按钮和浮层是两个独立槽位，必须共享同一份状态；内置只有 React，
    // 没有 ReactDOM，所以不自己 portal，直接注册到宿主的 shell.overlay 槽。
    const busState = { open: false, listeners: new Set() }
    function setBusOpen(next) {
      if (busState.open === next) return
      busState.open = next
      for (const fn of busState.listeners) {
        try { fn() } catch { /* 单个订阅者出错不影响其它 */ }
      }
    }
    // ── 可折叠分区 ────────────────────────────────────────────────────────
    // 面板曾经是"一长条"，消息/审计把会话列表挤到很下面，要滚很久。现在：
    // 会话常开（自带滚动），消息/审计默认收起，待批/授权只有真有内容才出现。
    const sectionOpen = { sessions: true, approvals: true, grants: true, messages: false, audit: false }
    const sectionListeners = new Set()
    function toggleSection(id) {
      sectionOpen[id] = !sectionOpen[id]
      for (const fn of sectionListeners) {
        try { fn() } catch { /* 单个订阅者出错不影响其它 */ }
      }
    }
    function useSectionOpen(id) {
      const [open, setOpen] = React.useState(sectionOpen[id] !== false)
      React.useEffect(() => {
        const fn = () => setOpen(sectionOpen[id] !== false)
        sectionListeners.add(fn)
        return () => { sectionListeners.delete(fn) }
      }, [id])
      return open
    }

    function Section({ id, title, count, children }) {
      const open = useSectionOpen(id)
      return h('div', { style: styles.section },
        h('div', {
          role: 'button',
          tabIndex: -1,
          onClick: () => toggleSection(id),
          style: { ...styles.sectionHead, ...(open ? styles.sectionHeadOpen : {}) },
          title: open ? '收起' : '展开',
        },
          h('span', { style: styles.chevron }, open ? '▾' : '▸'),
          h('span', { style: styles.sectionTitleText }, title),
          h('span', { style: styles.sectionCount }, String(count ?? '')),
        ),
        open ? h('div', { style: styles.sectionBody }, children) : null,
      )
    }

    function useBusOpen() {      const [open, setOpen] = React.useState(busState.open)
      React.useEffect(() => {
        const fn = () => setOpen(busState.open)
        busState.listeners.add(fn)
        fn()
        return () => { busState.listeners.delete(fn) }
      }, [])
      return [open, setBusOpen]
    }

    // 浮层槽里的宿主：打开时渲染面板 + 遮罩，关闭时渲染 null。
    function BusOverlay() {
      const [open, setOpen] = useBusOpen()
      if (!open) return null
      return h('div', {
        style: {
          position: 'fixed',
          // 顶部让出 44px：右上角是窗口的最小化/最大化/关闭，不能盖住。
          top: '44px',
          right: '0',
          bottom: '0',
          zIndex: 40,
          display: 'flex',
          justifyContent: 'flex-end',
          background: 'rgba(0, 0, 0, 0.18)',
        },
        onClick: (event) => { if (event.target === event.currentTarget) setOpen(false) },
      }, h('div', {
        style: {
          width: 'min(420px, 92vw)',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          // 用宿主真实主题变量（--dsw-alias-*）。之前写成 --dsh-surface 不存在，
          // 于是落到深色兜底，浅色主题下就是一块黑的。
          background: 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #ffffff))',
          color: 'var(--dsw-alias-label-primary, #1b1b1b)',
          borderLeft: '1px solid var(--dsw-alias-border-l1, #d9d9d9)',
          borderTopLeftRadius: '10px',
          boxShadow: '-8px 0 24px rgba(0, 0, 0, 0.18)',
        },
      }, [
        // 顶部操作条：标题 + 关闭
        h('div', {
          key: 'bar',
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '8px 12px',
            borderBottom: '1px solid var(--dsw-alias-border-l1, #d9d9d9)',
            flex: '0 0 auto',
          },
        }, [
          h('span', { key: 'title', style: { fontSize: '12px', fontWeight: 600 } }, t('open')),
          h('button', {
            key: 'close',
            type: 'button',
            onClick: () => setOpen(false),
            title: '关闭',
            style: {
              border: '0 none',
              background: 'transparent',
              color: 'var(--dsw-alias-label-secondary, #666)',
              cursor: 'pointer',
              fontSize: '14px',
              lineHeight: 1,
              padding: '2px 6px',
              borderRadius: '6px',
              appearance: 'none',
            },
          }, '×'),
        ]),
        h('div', { key: 'body', style: { flex: '1 1 auto', minHeight: '0', overflowY: 'auto' } },
          h(BusPanel)),
      ]))
    }

    return {
      // ⚠️ inject 是**硬依赖**：列了宿主没有的服务 → 整个客户端半边静默不加载。
      // rc.5 实测客户端只有 layout / locale / sessions / slots / theme / timer /
      // uiWorkspace / workspaces —— sidebarRight / sidebarRightTabs **不存在**
      // （0.2.0 起所有人没面板的真因）。侧栏相关一律用 ctx.get 做可选。
      inject: ['slots', 'layout', 'locale'],
      apply(ctx) {
        busCtx = ctx
        // 以页面 <html lang> 为准：宿主界面是中文时它一定是 zh-CN；
        // ctx.locale 的 id 在桌面端可能是 'en' 而界面仍是中文，不能拿来判语言。
        try {
          const html = String(document?.documentElement?.lang ?? '').toLowerCase()
          if (html) lang = html.startsWith('en') ? 'en' : 'zh'
        } catch { /* 保持默认（中文） */ }

        // 老宿主兼容：有右栏服务就额外注册一个标签（新宿主没有，走浮层）。
        const tabs = ctx.get('sidebarRightTabs')
        if (tabs) {
          ctx.effect(() => tabs.register({
            id: KIND,
            kind: KIND,
            title: () => t('open'),
          }), 'session-bus: tab type')

          ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab',
            key: KIND,
          }, BusPanel)), 'session-bus: tab body')
        }

        // 浮层宿主（rc.5 起的主形态）
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-bus-panel',
          order: 90,
        }, BusOverlay)), 'session-bus: overlay')

        // 输入框下方的开合按钮
        ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'session-bus-open',
          order: 90,
        }, OpenButton)), 'session-bus: open button')

        // 实验（0.3.2）：客户端到底能不能收到别的会话的 approval/request？
        // 能收到 → 才有资格谈「面板一键批」；同时把 this 上的相关字段上报，看有没有 clientId/eventId。
        // 无论结果如何都 return next()，不影响内置审批卡。
        ctx.effect(() => {
          const remote = ctx.get('remote')
          if (remote === undefined || typeof remote.$on !== 'function') {
            void reportNotice('client-remote-unavailable')
            return () => {}
          }
          void reportNotice('client-remote-ok')
          return remote.$on('approval/request', function approvalObserver(request, next) {
            try {
              const read = (pick) => {
                try { return pick() } catch { return '?' }
              }
              const keys = read(() => Object.keys(this ?? {}).join('|'))
              const eventId = read(() => String(this?.eventId ?? ''))
              const clientId = read(() => String(this?.clientId ?? ''))
              const sessionId = read(() => String(request?.agent?.session?.id ?? request?.agent?.id ?? ''))
              void reportNotice(
                `client-approval-seen tool=${String(request?.toolName ?? '?')} session=${sessionId.slice(0, 16)} `
                + `eventId=${eventId.slice(0, 24)} clientId=${clientId.slice(0, 24)} thisKeys=${keys.slice(0, 120)}`,
              )
            } catch { /* 上报失败绝不影响审批 */ }
            return next()
          })
        }, 'session-bus: approval observer (experiment)')

        // 版本握手：面板一挂载就报版本，之后每分钟一次。
        // 宿主侧 /api/state 的 panelVersion / panelPingMinutesAgo 就是「新面板到底上没上」的判据。
        ctx.effect(() => {
          const ping = () => {
            try {
              void fetch(PANEL_PING_ROUTE, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ version: PANEL_VERSION }),
              }).catch(() => {})
            } catch { /* 上报失败不影响面板 */ }
          }
          ping()
          const timer = setInterval(ping, 60000)
          return () => clearInterval(timer)
        }, 'session-bus: panel ping')
      },
    }
  },
})



