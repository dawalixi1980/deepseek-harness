/**
 * Client half of the event-wiki panel.
 * Left-sidebar panel: event tree + settings strip (wiki root, agent hookup,
 * GitHub repo pull/push, and conversation collection).
 */
window.__ModuleLoader__.load({
  id: '@local/event-wiki-panel',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const PANEL_ID = 'event-wiki';
    const ROUTE_TREE = '/event-wiki/tree';
    const ROUTE_SETTINGS = '/event-wiki/settings';
    const ROUTE_AGENTS = '/event-wiki/agents';
    const ROUTE_GIT = '/event-wiki/git';
    const ROUTE_COLLECT = '/event-wiki/collect';
    const ROUTE_MERGE = '/event-wiki/merge';

    let remoteRef = null;

    const CSS = `
.ewp-root{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary,#1f2329)}
.ewp-head{display:flex;align-items:flex-start;gap:10px;padding:16px 24px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08))}
.ewp-head-main{min-width:0;flex:1}
.ewp-title{margin:0;font-size:16px;font-weight:600;line-height:1.4}
.ewp-sub{margin-top:4px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#6b7280);word-break:break-all}
.ewp-btn{flex:none;font:inherit;font-size:12px;padding:5px 10px;border-radius:8px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-1,transparent);
  color:var(--dsw-alias-label-primary,#1f2329)}
.ewp-btn:hover{background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04))}
.ewp-btn:disabled{opacity:.45;cursor:default}
.ewp-btn[data-primary="1"]{border-color:var(--dsw-alias-brand-primary,#3b5bdb);color:var(--dsw-alias-brand-primary,#3b5bdb)}
.ewp-settings{padding:10px 24px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));
  background:var(--dsw-alias-bg-layer-1,transparent);font-size:12px;display:flex;flex-direction:column;gap:8px}
.ewp-field{display:flex;gap:6px;align-items:center}
.ewp-input{flex:1;min-width:0;font:inherit;font-size:12px;padding:5px 9px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.14));background:var(--dsw-alias-bg-base,transparent);
  color:inherit}
.ewp-label{color:var(--dsw-alias-label-secondary,#6b7280);white-space:nowrap;min-width:42px}
.ewp-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:var(--dsw-alias-label-secondary,#6b7280)}
.ewp-agents{display:flex;flex-wrap:wrap;gap:6px}
.ewp-agent{display:flex;align-items:center;gap:6px;padding:4px 8px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.10))}
.ewp-agent[data-on="1"]{border-color:var(--dsw-alias-state-success-primary,#16a34a)}
.ewp-agent[data-stale="1"]{border-color:var(--dsw-alias-state-warn-primary,#d97706)}
.ewp-agent-name{font-size:12px}
.ewp-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-state-idle-primary,#9ca3af)}
.ewp-dot[data-s="on"]{background:var(--dsw-alias-state-success-primary,#16a34a)}
.ewp-dot[data-s="open"]{background:var(--dsw-alias-state-warn-primary,#d97706)}
.ewp-dot[data-s="done"]{background:var(--dsw-alias-state-success-primary,#16a34a)}
.ewp-hint{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#6b7280);word-break:break-word}
.ewp-hint[data-err="1"]{color:var(--dsw-alias-state-error-primary,#dc2626)}
.ewp-body{flex:1;min-height:0;overflow:auto;padding:8px 24px 28px}
.ewp-card{margin:8px 0;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));border-radius:10px;
  background:var(--dsw-alias-bg-layer-1,transparent);overflow:hidden;transition:border-color .12s ease,opacity .12s ease}
.ewp-card[data-drop="1"]{border-color:var(--dsw-alias-brand-primary,#3b5bdb);box-shadow:0 0 0 2px var(--dsw-alias-brand-primary,#3b5bdb) inset}
.ewp-card[data-dragging="1"]{opacity:.45}
.ewp-card[data-merged="1"]{opacity:.7}
.ewp-row{display:flex;align-items:center;gap:10px;width:100%;padding:11px 14px;border:0;background:none;
  cursor:pointer;font:inherit;color:inherit;text-align:left}
.ewp-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.035))}
.ewp-name{flex:1;min-width:0;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ewp-meta{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,#6b7280);white-space:nowrap}
.ewp-chev{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary,#6b7280);transition:transform .15s ease}
.ewp-chev[data-open="1"]{transform:rotate(90deg)}
.ewp-subs{padding:2px 14px 8px;border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.07))}
.ewp-sub{display:flex;align-items:flex-start;gap:8px;padding:7px 0;font-size:13px;line-height:1.5}
.ewp-sub + .ewp-sub{border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.05))}
.ewp-sub .ewp-dot{margin-top:6px}
.ewp-sub-body{flex:1;min-width:0}
.ewp-sub-out{margin-top:2px;font-size:12px;color:var(--dsw-alias-label-secondary,#6b7280);word-break:break-word}
.ewp-state{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,#6b7280);white-space:nowrap}
.ewp-msg{padding:22px 0;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary,#6b7280)}
.ewp-msg[data-err="1"]{color:var(--dsw-alias-state-error-primary,#dc2626)}
.ewp-counts{display:flex;gap:14px;padding:8px 24px 0;font-size:12px;color:var(--dsw-alias-label-secondary,#6b7280)}
`;

    function statusKind(status) {
      if (status === '已成') return 'done';
      if (status === '未闭环' || status === '') return 'open';
      return 'idle';
    }

    async function getJson(url) {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }

    async function postJson(url, body) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      return res.json();
    }

    function PanelIcon({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M4 2.5v11', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: 0.55 }),
        h('circle', { cx: 4, cy: 2.75, r: 1.5, fill: 'currentColor' }),
        h('circle', { cx: 4, cy: 8, r: 1.5, fill: 'currentColor' }),
        h('circle', { cx: 4, cy: 13.25, r: 1.5, fill: 'currentColor' }),
        h('path', { d: 'M4 2.75h2.2M4 8h2.2M4 13.25h2.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: 0.55 }),
        h('rect', { x: 8.2, y: 1.6, width: 5.6, height: 2.4, rx: 0.9, fill: 'currentColor', opacity: 0.85 }),
        h('rect', { x: 8.2, y: 6.85, width: 5.6, height: 2.4, rx: 0.9, fill: 'currentColor', opacity: 0.85 }),
        h('rect', { x: 8.2, y: 12.1, width: 5.6, height: 2.4, rx: 0.9, fill: 'currentColor', opacity: 0.85 }),
      );
    }

    function EventCard({ event, onRequestMerge }) {
      const [open, setOpen] = useState(false);
      const [over, setOver] = useState(false);
      const subs = Array.isArray(event.subevents) ? event.subevents : [];
      const openSubs = subs.filter((s) => statusKind(s.status) === 'open').length;
      const meta = openSubs > 0 ? `${openSubs}/${subs.length} 待办` : `${subs.length} 子事件`;
      const merged = event.status === '已合并';

      return h(
        'div',
        {
          className: 'ewp-card',
          'data-drop': over ? '1' : '0',
          'data-merged': merged ? '1' : '0',
          draggable: true,
          onDragStart: (e) => {
            e.dataTransfer.setData('text/plain', event.id);
            e.dataTransfer.effectAllowed = 'move';
            e.currentTarget.setAttribute('data-dragging', '1');
          },
          onDragEnd: (e) => {
            e.currentTarget.removeAttribute('data-dragging');
            setOver(false);
          },
          onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!over) setOver(true);
          },
          onDragLeave: () => setOver(false),
          onDrop: (e) => {
            e.preventDefault();
            setOver(false);
            const source = e.dataTransfer.getData('text/plain');
            if (source && source !== event.id) onRequestMerge(source, event.id);
          },
        },
        h(
          'button',
          { type: 'button', className: 'ewp-row', onClick: () => setOpen((v) => !v), disabled: subs.length === 0, 'aria-expanded': open },
          h('span', { className: 'ewp-dot', 'data-s': statusKind(event.status) }),
          h('span', { className: 'ewp-name', title: event.title }, event.title),
          h('span', { className: 'ewp-meta' }, merged && event.mergedInto ? `已并入 ${event.mergedInto.slice(11) || event.mergedInto}` : event.status || '未闭环'),
          subs.length > 0 ? h('span', { className: 'ewp-meta' }, meta) : null,
          subs.length > 0 ? h('span', { className: 'ewp-chev', 'data-open': open ? '1' : '0' }, '▶') : null,
        ),
        open && subs.length > 0
          ? h(
              'div',
              { className: 'ewp-subs' },
              subs.map((s) =>
                h(
                  'div',
                  { className: 'ewp-sub', key: s.id },
                  h('span', { className: 'ewp-dot', 'data-s': statusKind(s.status) }),
                  h('div', { className: 'ewp-sub-body' }, h('div', null, s.title), s.output ? h('div', { className: 'ewp-sub-out' }, s.output) : null),
                  h('span', { className: 'ewp-state' }, s.status || ''),
                ),
              ),
            )
          : null,
      );
    }

    function SettingsStrip({ settings, git, onReload, notify }) {
      const [draft, setDraft] = useState(settings ? settings.workspace : '');
      const [repo, setRepo] = useState(git && git.remote ? git.remote : '');
      const [busy, setBusy] = useState('');
      const [collectInfo, setCollectInfo] = useState('');
      const inputRef = useRef(null);

      useEffect(() => {
        setDraft(settings ? settings.workspace : '');
      }, [settings]);
      useEffect(() => {
        setRepo(git && git.remote ? git.remote : '');
      }, [git]);

      const save = async () => {
        setBusy('save');
        try {
          const r = await postJson(ROUTE_SETTINGS, { workspace: draft });
          if (!r.ok) throw new Error(r.reason || '保存失败');
          notify('');
          onReload();
        } catch (e) {
          notify(`保存失败：${e.message}`, true);
        } finally {
          setBusy('');
        }
      };

      const pick = async () => {
        try {
          const picker = remoteRef && remoteRef.directoryPicker;
          if (picker && typeof picker.pick === 'function') {
            const chosen = await picker.pick(new AbortController().signal);
            if (typeof chosen === 'string' && chosen !== '') {
              setDraft(chosen);
              return;
            }
          }
        } catch (e) {
          notify(`系统选择框不可用：${e.message}`, true);
          return;
        }
        notify('这个环境不能弹系统选择框，请直接填路径后点「保存」', true);
        if (inputRef.current) inputRef.current.focus();
      };

      const toggleAgent = async (agent) => {
        const disconnecting = agent.connected && !agent.stale;
        setBusy(`agent:${agent.id}`);
        try {
          const r = await postJson(ROUTE_AGENTS, { id: agent.id, action: disconnecting ? 'disconnect' : 'connect' });
          if (!r.ok) throw new Error(r.reason || '操作失败');
          notify(`${agent.name} ${disconnecting ? '已断开' : agent.stale ? '已重配' : '已接入'}`);
          onReload();
        } catch (e) {
          notify(`${agent.name} 操作失败：${e.message}`, true);
        } finally {
          setBusy('');
        }
      };

      const gitDo = async (action) => {
        setBusy(`git:${action}`);
        try {
          const body = action === 'set-remote' ? { action, url: repo } : { action };
          const r = await postJson(ROUTE_GIT, body);
          if (!r.ok) throw new Error(r.reason || '操作失败');
          if (action === 'push') notify(r.committed ? '已提交并上传' : '没有改动，直接上传完成');
          else if (action === 'pull') notify('已拉取');
          else notify('仓库地址已保存');
          onReload();
        } catch (e) {
          notify(`${action} 失败：${e.message}`, true);
        } finally {
          setBusy('');
        }
      };

      const collect = async (full) => {
        setBusy('collect');
        setCollectInfo('');
        try {
          const r = await postJson(ROUTE_COLLECT, full ? { full: true } : {});
          if (!r.ok) throw new Error(r.reason || '扫描失败');
          const parts = (r.results || []).map((x) => (x.messages ? `${x.source} ${x.sessions} 会话/${x.messages} 条` : `${x.source} 无新内容`));
          setCollectInfo(`${full ? '全量' : '增量'}扫描完成：${parts.join('；')}。到聊天里说「处理收件箱」即可建事件。`);
          notify('');
          onReload();
        } catch (e) {
          notify(`扫描失败：${e.message}`, true);
        } finally {
          setBusy('');
        }
      };

      const g = git || {};
      const gitLine = g.isRepo
        ? `${g.branch || 'main'} · ${g.dirty || 0} 改动 · ↑${g.ahead || 0} ↓${g.behind || 0}`
        : '还不是 git 仓库';

      return h(
        'div',
        { className: 'ewp-settings' },
        h(
          'div',
          { className: 'ewp-field' },
          h('span', { className: 'ewp-label' }, '事件库'),
          h('input', {
            ref: inputRef,
            className: 'ewp-input',
            value: draft,
            spellCheck: false,
            onChange: (e) => setDraft(e.target.value),
            placeholder: 'D:\\桌面\\超长上下文工程',
          }),
          h('button', { className: 'ewp-btn', type: 'button', onClick: pick, disabled: busy !== '' }, '选择'),
          h('button', { className: 'ewp-btn', type: 'button', 'data-primary': '1', onClick: save, disabled: busy !== '' }, busy === 'save' ? '保存中…' : '保存'),
        ),
        h(
          'div',
          { className: 'ewp-agents' },
          (settings ? settings.agents : []).map((a) =>
            h(
              'div',
              { className: 'ewp-agent', key: a.id, 'data-on': a.connected ? '1' : '0', 'data-stale': a.stale ? '1' : '0', title: a.detail || a.file },
              h('span', { className: 'ewp-dot', 'data-s': a.stale ? 'open' : a.connected ? 'on' : 'idle' }),
              h('span', { className: 'ewp-agent-name' }, a.name),
              h(
                'button',
                { className: 'ewp-btn', type: 'button', onClick: () => toggleAgent(a), disabled: busy !== '' },
                busy === `agent:${a.id}` ? '…' : a.connected ? (a.stale ? '重配' : '断开') : '接入',
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'ewp-field' },
          h('span', { className: 'ewp-label' }, '仓库'),
          h('input', {
            className: 'ewp-input',
            value: repo,
            spellCheck: false,
            onChange: (e) => setRepo(e.target.value),
            placeholder: 'https://github.com/<你>/<仓库>.git',
          }),
          h('button', { className: 'ewp-btn', type: 'button', onClick: () => gitDo('set-remote'), disabled: busy !== '' }, '连接'),
          h('button', { className: 'ewp-btn', type: 'button', onClick: () => gitDo('pull'), disabled: busy !== '' }, busy === 'git:pull' ? '…' : '拉取'),
          h('button', { className: 'ewp-btn', type: 'button', 'data-primary': '1', onClick: () => gitDo('push'), disabled: busy !== '' }, busy === 'git:push' ? '…' : '上传'),
        ),
        h(
          'div',
          { className: 'ewp-line' },
          h('span', null, gitLine),
          g.lastCommit ? h('span', null, `· ${g.lastCommit}`) : null,
        ),
        h(
          'div',
          { className: 'ewp-field' },
          h('button', { className: 'ewp-btn', type: 'button', onClick: () => collect(false), disabled: busy !== '' }, busy === 'collect' ? '扫描中…' : '扫描新增'),
          h('button', { className: 'ewp-btn', type: 'button', onClick: () => collect(true), disabled: busy !== '' }, '全量扫描'),
          h('span', { className: 'ewp-hint' }, collectInfo || '从 opencode / Claude Code / DSH 抓对话，落到 _inbox/'),
        ),
      );
    }

    function PanelPage() {
      const [tree, setTree] = useState({ phase: 'loading' });
      const [settings, setSettings] = useState(null);
      const [git, setGit] = useState(null);
      const [hint, setHint] = useState({ text: '', err: false });
      const [pending, setPending] = useState(null);
      const [busyMerge, setBusyMerge] = useState(false);

      const notify = useCallback((text, err) => setHint({ text: text || '', err: Boolean(err) }), []);

      const loadTree = useCallback(async () => {
        setTree({ phase: 'loading' });
        try {
          const data = await getJson(ROUTE_TREE);
          setTree(data && data.ok ? { phase: 'ready', data } : { phase: 'error', message: (data && data.reason) || '读取失败' });
        } catch (e) {
          setTree({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      }, []);

      const loadRest = useCallback(async () => {
        try {
          const s = await getJson(ROUTE_SETTINGS);
          if (s && s.ok) setSettings(s);
        } catch {
          /* 设置读不到不影响看树 */
        }
        try {
          const g = await getJson(ROUTE_GIT);
          if (g && g.ok) setGit(g);
        } catch {
          /* git 状态读不到不影响看树 */
        }
      }, []);

      const reload = useCallback(() => {
        void loadTree();
        void loadRest();
      }, [loadTree, loadRest]);

      useEffect(() => {
        reload();
      }, [reload]);

      const data = tree.phase === 'ready' ? tree.data : null;

      const titleOf = (id) => {
        const e = data && data.events ? data.events.find((x) => x.id === id) : null;
        return e ? e.title : id;
      };

      const doMerge = async () => {
        if (!pending) return;
        setBusyMerge(true);
        try {
          const r = await postJson(ROUTE_MERGE, { source: pending.sourceId, target: pending.targetId });
          if (!r.ok) throw new Error(r.reason || '合并失败');
          notify(`已把「${pending.sourceTitle}」的 ${r.moved} 个子事件并入「${pending.targetTitle}」`);
          setPending(null);
          reload();
        } catch (e) {
          notify(`合并失败：${e.message}`, true);
        } finally {
          setBusyMerge(false);
        }
      };

      return h(
        'div',
        { className: 'ewp-root' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'ewp-head' },
          h(
            'div',
            { className: 'ewp-head-main' },
            h('h1', { className: 'ewp-title' }, '事件库'),
            h('div', { className: 'ewp-sub' }, data ? data.workspace : '事件中心经验库'),
          ),
          h('button', { type: 'button', className: 'ewp-btn', onClick: reload, disabled: tree.phase === 'loading' }, tree.phase === 'loading' ? '…' : '刷新'),
        ),
        settings ? h(SettingsStrip, { settings, git, onReload: reload, notify }) : null,
        hint.text ? h('div', { className: 'ewp-counts' }, h('span', { className: 'ewp-hint', 'data-err': hint.err ? '1' : '0' }, hint.text)) : null,
        pending
          ? h(
              'div',
              { className: 'ewp-line', style: { padding: '8px 24px', background: 'var(--dsw-alias-bg-layer-2,rgba(0,0,0,.03))' } },
              h('span', null, `把「${pending.sourceTitle}」并入「${pending.targetTitle}」？源事件会保留并标记已合并`),
              h('button', { className: 'ewp-btn', type: 'button', 'data-primary': '1', onClick: doMerge, disabled: busyMerge }, busyMerge ? '合并中…' : '确认合并'),
              h('button', { className: 'ewp-btn', type: 'button', onClick: () => setPending(null), disabled: busyMerge }, '取消'),
            )
          : null,
        data && data.counts
          ? h(
              'div',
              { className: 'ewp-counts' },
              h('span', null, `${data.counts.events} 个事件`),
              h('span', null, `${data.counts.open} 个未闭环`),
              h('span', null, `${data.counts.subevents} 个子事件`),
            )
          : null,
        h(
          'div',
          { className: 'ewp-body' },
          tree.phase === 'loading' ? h('div', { className: 'ewp-msg' }, '正在读取事件库…') : null,
          tree.phase === 'error' ? h('div', { className: 'ewp-msg', 'data-err': '1' }, tree.message) : null,
          data && data.events && data.events.length === 0 ? h('div', { className: 'ewp-msg' }, '这个库里还没有事件。') : null,
          data && data.events
            ? data.events.map((e) =>
                h(EventCard, {
                  key: e.id,
                  event: e,
                  onRequestMerge: (sourceId, targetId) =>
                    setPending({
                      sourceId,
                      targetId,
                      sourceTitle: titleOf(sourceId),
                      targetTitle: titleOf(targetId),
                    }),
                }),
              )
            : null,
          data && data.events && data.events.length > 1
            ? h('div', { className: 'ewp-msg', style: { paddingTop: 10 } }, '提示：把一个事件拖到另一个事件上即可合并。')
            : null,
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          remoteRef = ctx.remote ?? null;
        } catch {
          remoteRef = null;
        }
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, PanelPage));
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 12, label: '事件库' }, PanelIcon),
        );
      },
    };
  },
});
