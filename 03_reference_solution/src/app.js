/**
 * 明账通 (LedgerLens CFO) — 主前端交互控制与状态管理模块
 * Pure ES2022 module, zero external dependencies.
 */

import {
  DEFAULT_RULES,
  fmtWan,
  fmtPct,
  fmtPp,
  fmtDays,
  fmtMultiple,
  safePctChange,
  getComparativeViews,
  computeWaterfall,
  computeDuPontTree,
  getMetricHistory,
  detectTurningPoints,
  runStressTest,
  buildStatementRows,
  exportStatementsCSV,
  exportHealthSummaryMarkdown,
} from './accounting_engine.js';

import {
  renderSparklineSVG,
  renderWaterfallSVG,
  renderDuPontTreeSVG,
  renderMetricTrendSVG,
  renderCashFlowDualAxisSVG,
  renderStressCompareSVG,
} from './finance_svg.js';

const state = {
  dataset: null,
  rules: DEFAULT_RULES,
  alerts: [],
  scope: 'quarter',        // 'quarter' | 'ytd' | 'annual'
  period: '2025Q4',        // active period
  statementTab: 'is',      // 'is' | 'bs' | 'cfs'
  collapsedGroups: new Set(),
  searchQuery: '',
  highlightedRowId: null,
  waterfallMode: 'yoy',    // 'yoy' | 'qoq'
  selectedWaterfallKey: null,
  selectedDuPontKey: 'roe_annualized',
  cfGranularity: 'quarter', // 'quarter' | 'annual'
  stressParams: {
    dsoDelta: 0,
    dioDelta: 0,
    dpoDelta: 0,
    materialCostPct: 0,
  },
  latestMdText: '',
};

const STRESS_PRESETS = {
  base: { dsoDelta: 0, dioDelta: 0, dpoDelta: 0, materialCostPct: 0 },
  adverse: { dsoDelta: 25, dioDelta: 20, dpoDelta: -12, materialCostPct: 8 },
  lean: { dsoDelta: -12, dioDelta: -10, dpoDelta: 8, materialCostPct: -5 },
};

const $ = (id) => document.getElementById(id);

function syncMobileChartScroll(container, mode, activeSelector = null) {
  if (!container) return;
  const applyScroll = () => {
    const maxScroll = container.scrollWidth - container.clientWidth;
    if (maxScroll <= 4) return;
    if (mode === 'center') {
      container.scrollLeft = Math.round(maxScroll / 2);
      return;
    }
    if (mode === 'active' && activeSelector) {
      const target = container.querySelector(activeSelector);
      if (target) {
        const cRect = container.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const mid = tRect.left - cRect.left + container.scrollLeft + tRect.width / 2;
        container.scrollLeft = Math.max(0, Math.min(maxScroll, Math.round(mid - container.clientWidth / 2)));
        return;
      }
    }
    container.scrollLeft = maxScroll;
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(applyScroll);
  } else {
    applyScroll();
  }
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wireTablistKeyboard(tablistEl) {
  if (!tablistEl) return;
  tablistEl.addEventListener('keydown', (e) => {
    const tabs = [...tablistEl.querySelectorAll('[role="tab"]')];
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    else return;
    e.preventDefault();
    tabs[nextIdx].focus();
    tabs[nextIdx].click();
  });
}

function triggerDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showTooltip(text, clientX, clientY) {
  const el = $('floating-tooltip');
  if (!el || !text) return;
  el.textContent = text;
  el.hidden = false;
  const pad = 14;
  const rect = el.getBoundingClientRect();
  let left = clientX + pad;
  let top = clientY + pad;
  if (left + rect.width > window.innerWidth - 10) left = Math.max(10, clientX - rect.width - pad);
  if (top + rect.height > window.innerHeight - 10) top = Math.max(10, clientY - rect.height - pad);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function hideTooltip() {
  const el = $('floating-tooltip');
  if (el) el.hidden = true;
}

function populatePeriodSelect() {
  const sel = $('period-select');
  sel.innerHTML = '';
  const options =
    state.scope === 'annual'
      ? state.dataset.annuals.map((a) => ({ value: a.period, label: `${a.period} 财年` }))
      : state.dataset.quarters.map((q) => ({
          value: q.period,
          label: state.scope === 'ytd' ? `${q.year}Q1–Q${q.quarter} 累计` : q.period,
        }));

  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    sel.appendChild(o);
  }
  if (!options.some((o) => o.value === state.period)) {
    state.period = options[options.length - 1].value;
  }
  sel.value = state.period;
}

function renderReconcileStrip(view) {
  const r = view.reconciliation;
  const dupontDisp = r.dupont_diff < 0.000001 ? '< 0.000001' : r.dupont_diff.toFixed(6);
  const el = $('reconcile-strip');
  el.innerHTML = `
    <span class="reconcile-badge ${r.all_balanced ? 'is-ok' : 'is-fail'}">
      ${r.all_balanced ? '✓ 三表严格勾稽平衡' : '✕ 勾稽异常'}
    </span>
    <span class="reconcile-item">口径：<strong>${escHtml(view.displayLabel)}</strong></span>
    <span class="reconcile-item">资产≡负债+权益差额：<strong>${r.balance_sheet_diff.toFixed(4)} 万</strong></span>
    <span class="reconcile-item">现金流差额：<strong>${r.cash_flow_diff.toFixed(4)} 万</strong></span>
    <span class="reconcile-item">未分配利润差额：<strong>${r.retained_earnings_diff.toFixed(4)} 万</strong></span>
    <span class="reconcile-item">杜邦 ROE 误差：<strong>${dupontDisp}</strong></span>
  `;
}

function renderAlerts() {
  const container = $('alerts-grid');
  container.innerHTML = state.alerts
    .map(
      (a) => `
      <button type="button" class="alert-card severity-${a.severity}" data-alert-period="${a.period}" data-alert-metric="${a.metricKey}">
        <div>
          <span class="alert-pill">${a.badge} · ${a.period}</span>
          <p class="alert-title">${a.title}</p>
          <p class="alert-detail">${a.detail}</p>
        </div>
        <span class="alert-cta">下钻该季 →</span>
      </button>
    `
    )
    .join('');

  container.querySelectorAll('.alert-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetPeriod = btn.dataset.alertPeriod;
      const targetMetric = btn.dataset.alertMetric;
      setScope('quarter', targetPeriod);
      if (targetMetric) {
        state.selectedDuPontKey = targetMetric;
      }
      renderAll();
    });
  });
}

function renderKpiCards(view, prevView, yoyView) {
  const is = view.income_statement;
  const cf = view.cash_flow;
  const m = view.metrics;

  const cards = [
    {
      key: 'revenue',
      label: '营业收入',
      unit: '万元',
      value: fmtWan(is.revenue, 2),
      yoy: safePctChange(is.revenue, yoyView?.income_statement.revenue),
      qoq: safePctChange(is.revenue, prevView?.income_statement.revenue),
      fmtDelta: (v) => fmtPct(v, 1, true),
      higherIsBetter: true,
      accent: '#1D5B9B',
    },
    {
      key: 'net_income',
      label: '归母净利润',
      unit: '万元',
      value: fmtWan(is.net_income, 2),
      yoy: safePctChange(is.net_income, yoyView?.income_statement.net_income),
      qoq: safePctChange(is.net_income, prevView?.income_statement.net_income),
      fmtDelta: (v) => fmtPct(v, 1, true),
      higherIsBetter: true,
      accent: '#0A785B',
    },
    {
      key: 'gross_margin',
      label: '综合毛利率',
      unit: '%',
      value: fmtPct(m.gross_margin, 2),
      yoy: yoyView ? m.gross_margin - yoyView.metrics.gross_margin : null,
      qoq: prevView ? m.gross_margin - prevView.metrics.gross_margin : null,
      fmtDelta: (v) => fmtPp(v, 2),
      higherIsBetter: true,
      accent: '#0A785B',
    },
    {
      key: 'roe_annualized',
      label: '年化 ROE',
      unit: '%',
      value: fmtPct(m.roe_annualized, 2),
      yoy: yoyView ? m.roe_annualized - yoyView.metrics.roe_annualized : null,
      qoq: prevView ? m.roe_annualized - prevView.metrics.roe_annualized : null,
      fmtDelta: (v) => fmtPp(v, 2),
      higherIsBetter: true,
      accent: '#0F2942',
    },
    {
      key: 'fcf',
      label: '自由现金流 FCF',
      unit: '万元',
      value: fmtWan(cf.fcf, 2),
      yoy: safePctChange(cf.fcf, yoyView?.cash_flow.fcf),
      qoq: safePctChange(cf.fcf, prevView?.cash_flow.fcf),
      fmtDelta: (v) => fmtPct(v, 1, true),
      higherIsBetter: true,
      accent: '#0A785B',
    },
    {
      key: 'ccc',
      label: '现金转换周期 CCC',
      unit: '天',
      titleHint: '现金转换周期 = DSO + DIO - DPO（天数越短资金效率越高）',
      value: fmtDays(m.ccc, 1),
      yoy: yoyView ? m.ccc - yoyView.metrics.ccc : null,
      qoq: prevView ? m.ccc - prevView.metrics.ccc : null,
      fmtDelta: (v) => fmtDays(v, 1, true),
      higherIsBetter: false,
      accent: '#B45309',
    },
  ];

  const pillClass = (val, higherIsBetter) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return 'is-neutral';
    if (Math.abs(val) < 1e-6) return 'is-neutral';
    const good = higherIsBetter ? val > 0 : val < 0;
    return good ? 'is-good' : 'is-bad';
  };

  const activeQ = state.scope === 'annual' ? `${view.year}Q4` : view.period;
  $('kpi-grid').innerHTML = cards
    .map((c) => {
      const hist = getMetricHistory(state.dataset, c.key);
      const spark = renderSparklineSVG(hist.series, activeQ, c.accent);
      return `
        <article class="kpi-card" title="${escHtml(c.titleHint || c.label)}">
          <div class="kpi-top">
            <span class="kpi-label">${escHtml(c.label)}</span>
            <span class="kpi-unit">${escHtml(c.unit)}</span>
          </div>
          <div class="kpi-value">${escHtml(c.value)}</div>
          <div class="kpi-deltas">
            <span class="delta-pill ${pillClass(c.yoy, c.higherIsBetter)}">同比 ${escHtml(c.fmtDelta(c.yoy))}</span>
            <span class="delta-pill ${pillClass(c.qoq, c.higherIsBetter)}">环比 ${escHtml(c.fmtDelta(c.qoq))}</span>
          </div>
          ${spark}
        </article>
      `;
    })
    .join('');
}

function updateFormulaInspector(row) {
  const el = $('formula-inspector');
  if (!row) return;
  el.innerHTML = `
    <span class="inspector-tag">${row.label}</span>
    <span class="inspector-text">
      <strong>公式：</strong>${row.formula} ｜
      <strong>当期代入：</strong>${row.calculationDetail} ｜
      <strong>跨表溯源：</strong>${row.crossTrace}
    </span>
  `;
}

function renderStatementTable(view, prevView, yoyView) {
  const isQuarter = view.scope === 'quarter';
  const compView = isQuarter ? prevView : yoyView;
  $('th-curr').textContent = `本期 (${view.period})`;
  $('th-prev').textContent = isQuarter
    ? (compView ? `上期 (${compView.period})` : '上期 (—)')
    : (compView ? `上年同期 (${compView.period})` : '上年同期 (—)');
  $('th-share').textContent = state.statementTab === 'bs' ? '占总资产%' : '占营收%';

  const groups = buildStatementRows(view, prevView, yoyView, state.statementTab);
  const query = state.searchQuery.trim().toLowerCase();
  const tbody = $('statement-tbody');
  const rowLookup = new Map();

  let html = '';
  let matchedRows = 0;

  for (const g of groups) {
    const filteredRows = query
      ? g.rows.filter(
          (r) =>
            r.label.toLowerCase().includes(query) ||
            r.formula.toLowerCase().includes(query) ||
            r.crossTrace.toLowerCase().includes(query)
        )
      : g.rows;

    if (filteredRows.length === 0) continue;

    const isCollapsed = !query && state.collapsedGroups.has(g.groupId);
    html += `
      <tr class="group-row ${isCollapsed ? 'is-collapsed' : ''}" data-group-id="${g.groupId}">
        <td colspan="6">
          <button type="button" class="group-toggle-btn" data-toggle-group="${g.groupId}" aria-expanded="${isCollapsed ? 'false' : 'true'}">
            <span class="group-caret" aria-hidden="true">▾</span>
            <span>${g.groupLabel}</span>
          </button>
        </td>
      </tr>
    `;

    if (!isCollapsed) {
      for (const r of filteredRows) {
        matchedRows += 1;
        rowLookup.set(r.id, r);
        const clsPct = (val) => {
          if (val === null || val === undefined || !Number.isFinite(val)) return 'val-muted';
          const good = r.invertPolarity ? val <= 0 : val >= 0;
          return good ? 'val-pos' : 'val-neg';
        };
        const isHl = state.highlightedRowId === r.id;
        html += `
          <tr class="data-row ${r.isTotal ? 'is-total' : ''} ${isHl ? 'is-highlighted' : ''}" data-row-id="${r.id}">
            <td class="col-name">
              <button type="button" class="cell-label-btn" data-inspect-row="${r.id}" aria-label="${r.label}，查看公式与勾稽溯源">
                <span>${r.label}</span>
                <span class="formula-dot" aria-hidden="true">ƒ</span>
              </button>
            </td>
            <td class="col-num">${fmtWan(r.value)}</td>
            <td class="col-num val-muted">${fmtWan(r.prevValue)}</td>
            <td class="col-num ${clsPct(r.yoyPct)}">${fmtPct(r.yoyPct, 1, true)}</td>
            <td class="col-num ${clsPct(r.qoqPct)}">${fmtPct(r.qoqPct, 1, true)}</td>
            <td class="col-num val-muted">${fmtPct(r.sharePct, 1)}</td>
          </tr>
        `;
      }
    }
  }

  if (matchedRows === 0) {
    html = `<tr><td colspan="6" style="text-align:center;padding:24px;color:#526074;">未匹配到包含「${escHtml(state.searchQuery.trim())}」的财务科目，请清空搜索框重试。</td></tr>`;
  }

  tbody.innerHTML = html;

  // Bind group expand/collapse
  tbody.querySelectorAll('[data-toggle-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gid = btn.dataset.toggleGroup;
      if (state.collapsedGroups.has(gid)) state.collapsedGroups.delete(gid);
      else state.collapsedGroups.add(gid);
      renderStatementTable(view, prevView, yoyView);
    });
  });

  // Bind hover & keyboard focus formula provenance
  tbody.querySelectorAll('tr.data-row').forEach((tr) => {
    const row = rowLookup.get(tr.dataset.rowId);
    if (!row) return;
    const tipText = `【${row.label}】公式：${row.formula}｜计算：${row.calculationDetail}｜溯源：${row.crossTrace}`;
    tr.addEventListener('mouseenter', (e) => {
      updateFormulaInspector(row);
      showTooltip(tipText, e.clientX, e.clientY);
    });
    tr.addEventListener('mousemove', (e) => showTooltip(tipText, e.clientX, e.clientY));
    tr.addEventListener('mouseleave', hideTooltip);
    tr.addEventListener('focusin', () => updateFormulaInspector(row));
    tr.addEventListener('click', () => {
      updateFormulaInspector(row);
      if (row.metricKey) {
        state.selectedDuPontKey = row.metricKey;
        renderDuPontSection(view);
      }
    });
  });
}

function setWaterfallMode(mode) {
  state.waterfallMode = mode;
  $('waterfall-mode-tabs').querySelectorAll('.seg-btn').forEach((b) => {
    const active = b.dataset.wfMode === state.waterfallMode;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function renderWaterfallSection(view, prevView, yoyView) {
  const baseView = state.waterfallMode === 'yoy' ? yoyView : prevView;
  const wf = computeWaterfall(view, baseView);
  const stage = $('waterfall-stage');
  stage.innerHTML = renderWaterfallSVG(wf, state.selectedWaterfallKey);

  const driversEl = $('waterfall-drivers');
  const foot = $('waterfall-footnote');
  if (!wf) {
    driversEl.innerHTML = '';
    const altMode = state.waterfallMode === 'yoy' ? 'qoq' : 'yoy';
    const altAvailable = altMode === 'yoy' ? Boolean(yoyView) : Boolean(prevView);
    const altLabel = altMode === 'yoy' ? '同比 YoY 归因' : '环比 QoQ 归因';
    const reason =
      view.scope !== 'quarter' && state.waterfallMode === 'qoq'
        ? `${view.displayLabel} 为跨期累计/财年口径，环比对比不可比，请使用「同比 YoY 归因」。`
        : `当前期间 ${escHtml(view.period)} 缺少${state.waterfallMode === 'yoy' ? '上年同期' : '上一期'}基准数据。`;
    foot.innerHTML = `${reason}${
      altAvailable
        ? `<button type="button" class="inline-link-btn" id="btn-switch-wf-alt">切换至${altLabel}</button>`
        : ''
    }`;
    const altBtn = $('btn-switch-wf-alt');
    if (altBtn) {
      altBtn.addEventListener('click', () => {
        setWaterfallMode(altMode);
        renderWaterfallSection(view, prevView, yoyView);
      });
    }
    return;
  }

  const sortedPos = [...wf.steps].filter((s) => s.delta > 0).sort((a, b) => b.delta - a.delta);
  const sortedNeg = [...wf.steps].filter((s) => s.delta < 0).sort((a, b) => a.delta - b.delta);
  const topPos = sortedPos[0];
  const topNeg = sortedNeg[0];
  const pctDelta = safePctChange(wf.currentNetIncome, wf.baseNetIncome);

  driversEl.innerHTML = `
    <div class="wf-driver-card">
      <div class="wf-driver-label">归母净利净变动</div>
      <div class="wf-driver-val ${wf.totalDelta >= 0 ? 'val-pos' : 'val-neg'}">${fmtWan(wf.totalDelta, 2, true)} 万</div>
      <div class="wf-driver-sub">变动幅度 ${fmtPct(pctDelta, 2, true)}<span class="nowrap">（${escHtml(wf.basePeriod)} → ${escHtml(wf.currentPeriod)}）</span></div>
    </div>
    <div class="wf-driver-card">
      <div class="wf-driver-label">头号正向拉动因子</div>
      <div class="wf-driver-val val-pos">${topPos ? `${fmtWan(topPos.delta, 2, true)} 万` : '无'}</div>
      <div class="wf-driver-sub">${topPos ? escHtml(topPos.label) : '本期无正贡献项'}</div>
    </div>
    <div class="wf-driver-card">
      <div class="wf-driver-label">头号负向拖累因子</div>
      <div class="wf-driver-val val-neg">${topNeg ? `${fmtWan(topNeg.delta, 2, true)} 万` : '无'}</div>
      <div class="wf-driver-sub">${topNeg ? escHtml(topNeg.label) : '本期无负拖累项'}</div>
    </div>
  `;

  foot.innerHTML = `
    <strong>归因闭合校验（${wf.reconciled ? 'PASS' : 'FAIL'}）：</strong>
    基准期 ${escHtml(wf.basePeriod)}（${fmtWan(wf.baseNetIncome)} 万）+ 7 项因子贡献之和（${fmtWan(wf.sumOfFactors, 2, true)} 万）
    = 本期 ${escHtml(wf.currentPeriod)}（${fmtWan(wf.currentNetIncome)} 万），残差 <strong>${wf.residual.toFixed(4)} 万元</strong>。
  `;

  stage.querySelectorAll('.wf-bar-group').forEach((g) => {
    const tip = g.dataset.tooltip;
    g.addEventListener('mouseenter', (e) => showTooltip(tip, e.clientX, e.clientY));
    g.addEventListener('mousemove', (e) => showTooltip(tip, e.clientX, e.clientY));
    g.addEventListener('mouseleave', hideTooltip);
    const onSelect = () => {
      const k = g.dataset.wfKey;
      state.selectedWaterfallKey = state.selectedWaterfallKey === k ? null : k;
      renderWaterfallSection(view, prevView, yoyView);
    };
    g.addEventListener('click', onSelect);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect();
      }
    });
  });
}

function renderDuPontSection(view) {
  const tree = computeDuPontTree(view);
  const selectedNode = tree.nodes[state.selectedDuPontKey] || tree.nodes.roe_annualized;

  const treeStage = $('dupont-tree-stage');
  treeStage.innerHTML = renderDuPontTreeSVG(tree, selectedNode.key);
  syncMobileChartScroll(treeStage, 'center');

  $('dupont-selected-bar').innerHTML = `
    <span><strong>已选驱动节点：</strong>${selectedNode.label}（当期 <strong>${selectedNode.formatted}</strong>）</span>
    <span><strong>公式：</strong>${selectedNode.formula}</span>
  `;

  const jumpBtn = $('btn-jump-stmt');
  jumpBtn.dataset.targetTab = selectedNode.statementTab;
  jumpBtn.dataset.targetRow = selectedNode.statementRowId;

  const history = getMetricHistory(state.dataset, selectedNode.key);
  const activeQ = state.scope === 'annual' ? `${view.year}Q4` : view.period;
  const trendStage = $('dupont-trend-stage');
  trendStage.innerHTML = renderMetricTrendSVG(history, activeQ);
  syncMobileChartScroll(trendStage, 'active', `.trend-pt[data-period="${activeQ}"]`);

  // Bind DuPont node click & keyboard
  treeStage.querySelectorAll('.dupont-node').forEach((g) => {
    const activate = () => {
      state.selectedDuPontKey = g.dataset.dupontKey;
      renderDuPontSection(view);
    };
    g.addEventListener('click', activate);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });

  // Bind Trend points hover, click & keyboard to jump period
  trendStage.querySelectorAll('.trend-pt').forEach((pt) => {
    const tip = pt.dataset.tooltip;
    pt.addEventListener('mouseenter', (e) => showTooltip(tip, e.clientX, e.clientY));
    pt.addEventListener('mousemove', (e) => showTooltip(tip, e.clientX, e.clientY));
    pt.addEventListener('mouseleave', hideTooltip);
    const pickPeriod = () => {
      setScope('quarter', pt.dataset.period);
      renderAll();
    };
    pt.addEventListener('click', pickPeriod);
    pt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pickPeriod();
      }
    });
  });
}

function renderCashFlowSection(view) {
  const records = state.cfGranularity === 'annual' ? state.dataset.annuals : state.dataset.quarters;
  const activeKey = state.cfGranularity === 'annual' ? `FY${view.year}` : view.period;
  const stage = $('cashflow-stage');
  stage.innerHTML = renderCashFlowDualAxisSVG(records, activeKey);
  syncMobileChartScroll(stage, 'active', `.cf-group[data-period="${activeKey}"]`);

  const cf = view.cash_flow;
  const ratio = view.metrics.cash_to_net_income;
  $('cf-summary-strip').innerHTML = `
    <div class="cf-stat">
      <div class="cf-stat-label">当期经营现金流 CFO</div>
      <div class="cf-stat-val ${cf.cfo < 0 ? 'val-neg' : ''}">${fmtWan(cf.cfo)} 万</div>
    </div>
    <div class="cf-stat">
      <div class="cf-stat-label">当期自由现金流 FCF</div>
      <div class="cf-stat-val ${cf.fcf < 0 ? 'val-neg' : 'val-pos'}">${fmtWan(cf.fcf)} 万</div>
    </div>
    <div class="cf-stat">
      <div class="cf-stat-label">当期净现比 (CFO/净利)</div>
      <div class="cf-stat-val ${ratio < 1.0 ? 'val-neg' : 'val-pos'}">${fmtMultiple(ratio, 2)}</div>
    </div>
  `;

  // Compute executive cash-quality audit insights over active granularity
  const totalCfo = records.reduce((acc, r) => acc + r.cash_flow.cfo, 0);
  const totalFcf = records.reduce((acc, r) => acc + r.cash_flow.fcf, 0);
  const totalNi = records.reduce((acc, r) => acc + r.income_statement.net_income, 0);
  const avgRatio = totalNi > 0 ? totalCfo / totalNi : 0;
  const minRec = [...records].sort((a, b) => a.cash_flow.cfo - b.cash_flow.cfo)[0];
  const healthyCount = records.filter((r) => r.metrics.cash_to_net_income >= 1.0).length;

  $('cf-insights').innerHTML = `
    <div class="cf-insights-title">现金流质量审计要点（${state.cfGranularity === 'annual' ? 'FY2023–FY2025 财年汇总' : '2023Q1–2025Q4 全周期 12 季'}）</div>
    <ul class="cf-insights-list">
      <li>全周期累计 CFO <strong>${fmtWan(totalCfo, 0)} 万元</strong>、累计自由现金流 FCF <strong>${fmtWan(totalFcf, 0)} 万元</strong>，累计净现比 <strong>${fmtMultiple(avgRatio, 2)}</strong>（${healthyCount}/${records.length} 期达标 ≥1.0x）。</li>
      <li>现金流谷底出现在 <strong>${escHtml(minRec.period)}</strong>（CFO ${fmtWan(minRec.cash_flow.cfo, 0)} 万，净现比 ${fmtMultiple(minRec.metrics.cash_to_net_income, 2)}），主要系应收账款账期拉长所致；2025 年以来连续保持正向强造血。</li>
    </ul>
  `;

  const bindInteractiveNode = (el) => {
    const tip = el.dataset.tooltip;
    el.addEventListener('mouseenter', (e) => showTooltip(tip, e.clientX, e.clientY));
    el.addEventListener('mousemove', (e) => showTooltip(tip, e.clientX, e.clientY));
    el.addEventListener('mouseleave', hideTooltip);
    const onPick = () => {
      const p = el.dataset.period;
      setScope(p.startsWith('FY') ? 'annual' : 'quarter', p);
      renderAll();
    };
    el.addEventListener('click', onPick);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPick();
      }
    });
  };
  stage.querySelectorAll('.cf-group, .cf-dot').forEach(bindInteractiveNode);
}

function renderStressSection(view) {
  const res = runStressTest(view, state.stressParams, state.rules);

  // Sync clamped values back to inputs and live thumb-following pills
  const bounds = (state.rules && state.rules.stress_test_bounds) || DEFAULT_RULES.stress_test_bounds;
  const sliderSpecs = [
    { key: 'dso', val: res.params.dsoDelta, spec: bounds.dso_delta_days, unit: ' 天', decimals: 0, higherIsBad: true },
    { key: 'dio', val: res.params.dioDelta, spec: bounds.dio_delta_days, unit: ' 天', decimals: 0, higherIsBad: true },
    { key: 'dpo', val: res.params.dpoDelta, spec: bounds.dpo_delta_days, unit: ' 天', decimals: 0, higherIsBad: false },
    { key: 'mat', val: res.params.materialCostPct, spec: bounds.material_cost_pct, unit: '%', decimals: 1, higherIsBad: true },
  ];
  for (const { key, val, spec, unit, decimals, higherIsBad } of sliderSpecs) {
    $(`range-${key}`).value = val;
    if (document.activeElement !== $(`input-${key}`)) {
      $(`input-${key}`).value = val;
    }
    const pill = $(`pill-${key}`);
    if (pill && spec) {
      const span = spec.max - spec.min;
      const pct = span > 0 ? Math.max(0, Math.min(1, (val - spec.min) / span)) : 0.5;
      pill.style.left = `clamp(30px, calc(${(pct * 100).toFixed(2)}% + ${((0.5 - pct) * 16).toFixed(2)}px), calc(100% - 30px))`;
      const isZero = Math.abs(val) < 1e-9;
      const numStr = decimals > 0 ? val.toFixed(decimals) : String(val);
      pill.textContent = isZero
        ? `${decimals > 0 ? '0.0' : '0'}${unit}`
        : `${val > 0 ? '+' : ''}${numStr}${unit}`;
      pill.className = `slider-thumb-pill ${
        isZero ? 'is-base' : (higherIsBad ? val > 0 : val < 0) ? 'is-bad' : 'is-good'
      }`;
    }
  }

  const toast = $('stress-validation-msg');
  if (res.clampedWarnings.length > 0) {
    toast.textContent = `输入边界保护：${res.clampedWarnings.join(' ')}`;
    toast.hidden = false;
  } else {
    toast.hidden = true;
  }

  const riskEl = $('stress-risk-banner');
  const riskLevel = res.risk.overall_level || (
    res.risk.debt_redline.breached || res.risk.liquidity_breach
      ? 'danger'
      : res.risk.debt_redline.level === 'warning' || res.risk.fcf_stress
        ? 'warning'
        : 'safe'
  );
  riskEl.className = `stress-risk-banner level-${riskLevel}`;
  riskEl.innerHTML = `
    <div><strong>杠杆红线研判：</strong>${escHtml(res.risk.debt_redline.label)}（模拟资产负债率 ${res.simulated.debt_ratio_pct.toFixed(2)}%，基准 ${res.baseline.debt_ratio_pct.toFixed(2)}%）</div>
    <div style="margin-top:3px;font-weight:500;"><strong>流动性研判：</strong>${escHtml(res.risk.liquidity_message)}</div>
  `;

  const metricsHtml = [
    {
      label: '模拟现金转换周期 CCC',
      val: fmtDays(res.simulated.ccc, 1),
      sub: `基准 ${fmtDays(res.baseline.ccc, 1)}（${fmtDays(res.deltas.ccc_days, 1, true)}）`,
      cls: res.deltas.ccc_days > 0 ? 'val-neg' : res.deltas.ccc_days < 0 ? 'val-pos' : 'val-muted',
    },
    {
      label: '营运资金现金影响',
      val: `${fmtWan(res.deltas.wc_cash_impact, 2, true)} 万`,
      sub: `DSO ${res.simulated.dso.toFixed(1)} / DIO ${res.simulated.dio.toFixed(1)} / DPO ${res.simulated.dpo.toFixed(1)}`,
      cls: res.deltas.wc_cash_impact < 0 ? 'val-neg' : res.deltas.wc_cash_impact > 0 ? 'val-pos' : 'val-muted',
    },
    {
      label: '模拟自由现金流 FCF',
      val: `${fmtWan(res.simulated.fcf)} 万`,
      sub: `基准 ${fmtWan(res.baseline.fcf)} 万（${fmtWan(res.deltas.fcf_delta, 2, true)}）`,
      cls: res.deltas.fcf_delta < 0 ? 'val-neg' : res.deltas.fcf_delta > 0 ? 'val-pos' : 'val-muted',
    },
    {
      label: '模拟综合毛利率',
      val: fmtPct(res.simulated.gross_margin, 2),
      sub: `基准 ${fmtPct(res.baseline.gross_margin, 2)}（${res.deltas.gross_margin_pp >= 0 ? '+' : ''}${res.deltas.gross_margin_pp.toFixed(2)}pp）`,
      cls: res.deltas.gross_margin_pp < 0 ? 'val-neg' : res.deltas.gross_margin_pp > 0 ? 'val-pos' : 'val-muted',
    },
    {
      label: '模拟归母净利润',
      val: `${fmtWan(res.simulated.net_income)} 万`,
      sub: `基准 ${fmtWan(res.baseline.net_income)} 万（${fmtWan(res.deltas.net_income_delta, 2, true)}）`,
      cls: res.deltas.net_income_delta < 0 ? 'val-neg' : res.deltas.net_income_delta > 0 ? 'val-pos' : 'val-muted',
    },
    {
      label: '模拟期末货币资金',
      val: `${fmtWan(res.simulated.cash)} 万`,
      sub: res.simulated.emergency_debt_needed > 0
        ? `含紧急过桥融资 +${fmtWan(res.simulated.emergency_debt_needed, 0)} 万`
        : `模拟资产负债平衡差 ${res.simulated.bs_reconciliation_diff.toFixed(4)}`,
      cls: res.simulated.emergency_debt_needed > 0 ? 'val-neg' : 'val-pos',
    },
  ]
    .map(
      (item) => `
      <div class="stress-kpi">
        <div class="stress-kpi-label">${item.label}</div>
        <div class="stress-kpi-val">${item.val}</div>
        <div class="stress-kpi-sub ${item.cls}">${item.sub}</div>
      </div>
    `
    )
    .join('');

  $('stress-metrics-grid').innerHTML = metricsHtml;
  $('stress-chart-stage').innerHTML = renderStressCompareSVG(res);

  // Sync active visual highlight on preset buttons
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    const p = STRESS_PRESETS[btn.dataset.preset];
    const matched = Boolean(
      p &&
        Math.abs(res.params.dsoDelta - p.dsoDelta) < 1e-6 &&
        Math.abs(res.params.dioDelta - p.dioDelta) < 1e-6 &&
        Math.abs(res.params.dpoDelta - p.dpoDelta) < 1e-6 &&
        Math.abs(res.params.materialCostPct - p.materialCostPct) < 1e-6
    );
    btn.classList.toggle('is-active', matched);
    btn.setAttribute('aria-pressed', matched ? 'true' : 'false');
  });
  return res;
}

function setScope(newScope, optionalPeriod = null) {
  state.scope = newScope;
  $('scope-tabs').querySelectorAll('.seg-btn').forEach((b) => {
    const active = b.dataset.scope === newScope;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  if (optionalPeriod) {
    state.period = optionalPeriod;
  } else if (newScope === 'annual' && !state.period.startsWith('FY')) {
    state.period = `FY${state.period.slice(0, 4)}`;
  } else if (newScope !== 'annual' && state.period.startsWith('FY')) {
    state.period = `${state.period.replace('FY', '')}Q4`;
  }
  if (newScope !== 'quarter' && state.waterfallMode === 'qoq') {
    setWaterfallMode('yoy');
  }
  populatePeriodSelect();
}

function setStatementTab(stmt) {
  state.statementTab = stmt;
  $('statement-tabs').querySelectorAll('.seg-btn').forEach((b) => {
    const active = b.dataset.stmt === stmt;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function renderAll() {
  const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
  renderReconcileStrip(current);
  renderKpiCards(current, prev, yoy);
  renderStatementTable(current, prev, yoy);
  renderWaterfallSection(current, prev, yoy);
  renderDuPontSection(current);
  renderCashFlowSection(current);
  renderStressSection(current);
}

function bindStaticEvents() {
  // Scope tabs
  $('scope-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope]');
    if (!btn) return;
    setScope(btn.dataset.scope);
    renderAll();
  });

  // Period dropdown
  $('period-select').addEventListener('change', (e) => {
    state.period = e.target.value;
    renderAll();
  });

  // Statement tabs
  $('statement-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stmt]');
    if (!btn) return;
    setStatementTab(btn.dataset.stmt);
    state.highlightedRowId = null;
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    renderStatementTable(current, prev, yoy);
  });

  // Search box
  $('stmt-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    renderStatementTable(current, prev, yoy);
  });

  // Expand / Collapse all
  $('btn-expand-all').addEventListener('click', () => {
    state.collapsedGroups.clear();
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    renderStatementTable(current, prev, yoy);
  });
  $('btn-collapse-all').addEventListener('click', () => {
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    const groups = buildStatementRows(current, prev, yoy, state.statementTab);
    groups.forEach((g) => state.collapsedGroups.add(g.groupId));
    renderStatementTable(current, prev, yoy);
  });

  // Waterfall mode tabs
  $('waterfall-mode-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-wf-mode]');
    if (!btn) return;
    setWaterfallMode(btn.dataset.wfMode);
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    renderWaterfallSection(current, prev, yoy);
  });

  // WAI-ARIA Left/Right/Home/End keyboard navigation for all 4 tablists
  wireTablistKeyboard($('scope-tabs'));
  wireTablistKeyboard($('statement-tabs'));
  wireTablistKeyboard($('waterfall-mode-tabs'));
  wireTablistKeyboard($('cf-granularity-tabs'));

  // Jump from DuPont node to statement row
  $('btn-jump-stmt').addEventListener('click', (e) => {
    const tab = e.currentTarget.dataset.targetTab || 'is';
    const rowId = e.currentTarget.dataset.targetRow;
    setStatementTab(tab);
    state.collapsedGroups.clear();
    state.searchQuery = '';
    $('stmt-search').value = '';
    state.highlightedRowId = rowId;
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    renderStatementTable(current, prev, yoy);
    const targetTr = document.querySelector(`tr[data-row-id="${rowId}"]`);
    if (targetTr) {
      targetTr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const btn = targetTr.querySelector('.cell-label-btn');
      if (btn) btn.focus();
    }
  });

  // Cash flow granularity tabs
  $('cf-granularity-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cf-gran]');
    if (!btn) return;
    state.cfGranularity = btn.dataset.cfGran;
    $('cf-granularity-tabs').querySelectorAll('.seg-btn').forEach((b) => {
      const active = b.dataset.cfGran === state.cfGranularity;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const { current } = getComparativeViews(state.dataset, state.scope, state.period);
    renderCashFlowSection(current);
  });

  // Stress sliders + numeric inputs
  const bindings = [
    ['dso', 'dsoDelta'],
    ['dio', 'dioDelta'],
    ['dpo', 'dpoDelta'],
    ['mat', 'materialCostPct'],
  ];
  for (const [domKey, stateKey] of bindings) {
    $(`range-${domKey}`).addEventListener('input', (e) => {
      state.stressParams[stateKey] = Number(e.target.value);
      $(`input-${domKey}`).value = e.target.value;
      const { current } = getComparativeViews(state.dataset, state.scope, state.period);
      renderStressSection(current);
    });
    $(`input-${domKey}`).addEventListener('change', (e) => {
      state.stressParams[stateKey] = e.target.value;
      const { current } = getComparativeViews(state.dataset, state.scope, state.period);
      const res = renderStressSection(current);
      // Persist clamped value
      state.stressParams[stateKey] = res.params[stateKey];
      e.target.value = res.params[stateKey];
    });
  }

  // Stress presets
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      Object.assign(state.stressParams, STRESS_PRESETS[btn.dataset.preset]);
      const { current } = getComparativeViews(state.dataset, state.scope, state.period);
      renderStressSection(current);
    });
  });

  // Export CSV
  $('btn-export-csv').addEventListener('click', () => {
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    const csv = exportStatementsCSV(current, prev, yoy);
    triggerDownload(`恒川精工_三表汇总_${current.period}_${state.scope}.csv`, csv, 'text/csv;charset=utf-8');
  });

  // Export Markdown Modal
  $('btn-export-md').addEventListener('click', () => {
    const { current, prev, yoy } = getComparativeViews(state.dataset, state.scope, state.period);
    const stressRes = runStressTest(current, state.stressParams, state.rules);
    state.latestMdText = exportHealthSummaryMarkdown(state.dataset, current, prev, yoy, state.alerts, stressRes);
    $('md-preview-text').textContent = state.latestMdText;
    $('md-copy-status').textContent = '';
    $('md-modal').hidden = false;
    $('btn-close-modal').focus();
  });

  const closeModal = () => {
    $('md-modal').hidden = true;
    $('btn-export-md').focus();
  };
  $('btn-close-modal').addEventListener('click', closeModal);
  $('md-modal').addEventListener('click', (e) => {
    if (e.target === $('md-modal')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    const modal = $('md-modal');
    if (modal.hidden) return;
    if (e.key === 'Escape') {
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = [...modal.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  $('btn-copy-md').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.latestMdText);
      $('md-copy-status').textContent = '已复制到剪贴板 ✓';
    } catch {
      $('md-copy-status').textContent = '浏览器限制剪贴板访问，请使用右侧“下载 .md 文件”。';
    }
  });

  $('btn-download-md').addEventListener('click', () => {
    triggerDownload(`恒川精工_财务健康体检_${state.period}.md`, state.latestMdText, 'text/markdown;charset=utf-8');
  });
}

async function bootstrap() {
  try {
    const [dataResp, rulesResp] = await Promise.all([
      fetch('./data/statements_12q.json'),
      fetch('./data/accounting_rules.json'),
    ]);
    if (!dataResp.ok || !rulesResp.ok) {
      throw new Error(`静态数据加载失败（HTTP ${dataResp.status} / ${rulesResp.status}）`);
    }
    state.dataset = await dataResp.json();
    state.rules = await rulesResp.json();
    state.alerts = detectTurningPoints(state.dataset, state.rules);

    populatePeriodSelect();
    bindStaticEvents();
    renderAlerts();
    renderAll();

    // Expose read-only audit handle for automated inspection
    window.__LEDGERLENS_STATE__ = {
      getSnapshot: () => ({
        scope: state.scope,
        period: state.period,
        statementTab: state.statementTab,
        alertsCount: state.alerts.length,
        selectedDuPontKey: state.selectedDuPontKey,
      }),
    };
  } catch (err) {
    const banner = $('load-error-banner');
    banner.hidden = false;
    banner.textContent = `无法初始化财务数据集：${err.message}。请通过本地静态服务器启动（如 python3 -m http.server 8090 -d 03_reference_solution）后访问。`;
  }
}

bootstrap();
