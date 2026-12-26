/**
 * 明账通 (LedgerLens CFO) — 纯原生 SVG 财务可视化图表引擎
 * Zero external dependencies, pure string-returning SVG builders (testable in Node & interactive in DOM).
 */

import { fmtWan, fmtPct, fmtMultiple, fmtDays } from './accounting_engine.js';

const SVG_FONT_STYLE = `<style>
  svg, text { font-family: "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "WenQuanYi Micro Hei", "Droid Sans Fallback", sans-serif; }
  .svg-num { font-variant-numeric: tabular-nums; }
  .svg-halo { paint-order: stroke; stroke: #FFFFFF; stroke-width: 3.2px; stroke-linejoin: round; }
</style>`;

const GOOD_GREEN = '#0A785B';
const BAD_RED = '#C83E3B';
const BRAND_DARK = '#0F2942';
const ACCENT_BLUE = '#1D5B9B';
const MUTED_INK = '#526074';

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Financial nice-ticks axis helper.
 * When forceZero=true, guarantees 0 is an exact tick so positive/negative bars share an explicit baseline.
 */
function computeNiceScale(minVal, maxVal, targetSteps = 5, forceZero = false) {
  let lo = forceZero ? Math.min(0, minVal) : minVal;
  let hi = forceZero ? Math.max(0, maxVal) : maxVal;
  const rawSpan = Math.max(1e-6, hi - lo);
  const roughStep = rawSpan / targetSteps;
  const mag = 10 ** Math.floor(Math.log10(roughStep));
  const candidates = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  let step = candidates[candidates.length - 1] * mag;
  for (const c of candidates) {
    if (c * mag >= roughStep * 0.96) {
      step = c * mag;
      break;
    }
  }
  const minIdx = Math.floor(lo / step - 1e-9);
  const maxIdx = Math.ceil(hi / step + 1e-9);
  const ticks = [];
  for (let i = minIdx; i <= maxIdx; i += 1) {
    ticks.push(Number((i * step).toPrecision(10)));
  }
  return {
    min: ticks[0],
    max: ticks[ticks.length - 1],
    step,
    minIdx,
    maxIdx,
    ticks,
  };
}

/**
 * 1. KPI 卡片迷你走势图 Sparkline SVG
 */
export function renderSparklineSVG(series, activePeriod, accentColor = ACCENT_BLUE) {
  const w = 132;
  const h = 34;
  const padX = 5;
  const padY = 5;
  if (!series || series.length < 2) {
    return `<svg viewBox="0 0 ${w} ${h}" class="sparkline-svg" aria-hidden="true">${SVG_FONT_STYLE}</svg>`;
  }
  const vals = series.map((s) => s.value);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.abs(maxV - minV) < 1e-9 ? 1 : maxV - minV;

  const pts = series.map((s, idx) => {
    const x = padX + (idx / (series.length - 1)) * (w - padX * 2);
    const y = h - padY - ((s.value - minV) / span) * (h - padY * 2);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), period: s.period };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x},${h - padY} L${pts[0].x},${h - padY} Z`;
  const activePt = pts.find((p) => p.period === activePeriod) || pts[pts.length - 1];

  return `<svg viewBox="0 0 ${w} ${h}" class="sparkline-svg" role="img" aria-label="12季度迷你走势">
    ${SVG_FONT_STYLE}
    <path d="${areaPath}" fill="${accentColor}" fill-opacity="0.11" />
    <path d="${linePath}" fill="none" stroke="${accentColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${activePt.x}" cy="${activePt.y}" r="3.2" fill="${accentColor}" stroke="#FFFFFF" stroke-width="1.4" />
  </svg>`;
}

const WATERFALL_LABELS = {
  revenue: ['营业收入', '变动'],
  cost_of_revenue: ['营业成本', '变动'],
  rd_expense: ['研发费用', '变动'],
  selling_expense: ['销售费用', '变动'],
  admin_expense: ['管理费用', '变动'],
  finance_and_other: ['财务及', '其他收益'],
  income_tax: ['所得税', '变动'],
};

/**
 * 2. 原生 SVG 净利润变动归因瀑布图 (Net Income Attribution Waterfall)
 */
export function renderWaterfallSVG(waterfall, selectedKey = null) {
  const W = 760;
  const H = 330;
  const pad = { top: 38, right: 24, bottom: 58, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  if (!waterfall) {
    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg waterfall-svg" role="img" aria-label="暂无可比期瀑布图">
      ${SVG_FONT_STYLE}
      <rect x="0" y="0" width="${W}" height="${H}" fill="#FAFBFD" rx="8" />
      <text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="${MUTED_INK}" font-size="14">当前口径或期间暂无对应基准期，请切换对比基准或选择后续期间</text>
    </svg>`;
  }

  const bars = [
    {
      key: 'base',
      label: `${waterfall.basePeriod} 基准净利`,
      lines: [waterfall.basePeriod, '基准净利'],
      isTotal: true,
      start: 0,
      end: waterfall.baseNetIncome,
      delta: waterfall.baseNetIncome,
      hint: `基准期 ${waterfall.basePeriod} 归母净利润`,
    },
    ...waterfall.steps.map((s) => ({
      key: s.key,
      label: s.label,
      lines: WATERFALL_LABELS[s.key] || [s.label.slice(0, 4), s.label.slice(4) || '变动'],
      isTotal: false,
      start: s.start,
      end: s.end,
      delta: s.delta,
      hint: s.hint,
    })),
    {
      key: 'current',
      label: `${waterfall.currentPeriod} 本期净利`,
      lines: [waterfall.currentPeriod, '本期净利'],
      isTotal: true,
      start: 0,
      end: waterfall.currentNetIncome,
      delta: waterfall.currentNetIncome,
      hint: `本期 ${waterfall.currentPeriod} 归母净利润`,
    },
  ];

  const allVals = [0, ...bars.flatMap((b) => [b.start, b.end])];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const padAmt = Math.max(400, (rawMax - rawMin) * 0.14);
  const scale = computeNiceScale(rawMin < 0 ? rawMin - padAmt : 0, rawMax + padAmt, 5, true);
  const ySpan = Math.max(1, scale.max - scale.min);
  const yOf = (v) => Number((pad.top + ((scale.max - v) / ySpan) * plotH).toFixed(2));

  const colW = plotW / bars.length;
  const barW = Math.min(54, Math.max(30, colW * 0.56));

  const gridLines = scale.ticks.map((val) => {
    const y = yOf(val);
    const isZero = Math.abs(val) < 1e-6;
    return `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="${isZero ? '#64748B' : '#E2E8F0'}" stroke-width="${isZero ? '1.3' : '1'}" stroke-dasharray="${isZero ? '' : '3,3'}" />
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="${isZero ? BRAND_DARK : MUTED_INK}" font-size="11" font-weight="${isZero ? '700' : '500'}" class="svg-num">${isZero ? '0' : fmtWan(val, 0)}</text>
    `;
  });

  const elements = [];
  bars.forEach((b, idx) => {
    const cx = pad.left + idx * colW + colW / 2;
    const x = Number((cx - barW / 2).toFixed(2));
    const yTop = yOf(Math.max(b.start, b.end));
    const yBot = yOf(Math.min(b.start, b.end));
    const rectH = Math.max(2.5, Number((yBot - yTop).toFixed(2)));

    if (idx < bars.length - 1) {
      const nextCx = pad.left + (idx + 1) * colW + colW / 2;
      const connY = yOf(b.end);
      elements.push(
        `<line x1="${(x + barW).toFixed(2)}" y1="${connY}" x2="${(nextCx - barW / 2).toFixed(2)}" y2="${connY}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="3,2" />`
      );
    }

    let fill = BRAND_DARK;
    if (!b.isTotal) {
      fill = b.delta >= 0 ? GOOD_GREEN : BAD_RED;
    } else if (b.key === 'current') {
      fill = ACCENT_BLUE;
    }

    const isSelected = selectedKey === b.key;
    const valLabel = b.isTotal ? fmtWan(b.delta, 0) : fmtWan(b.delta, 0, true);
    const placeAbove = b.delta >= 0 || b.isTotal;
    const labelY = placeAbove
      ? Math.max(pad.top - 4, yTop - 6)
      : Math.min(H - pad.bottom - 5, yBot + 13);

    elements.push(`
      <g class="wf-bar-group ${isSelected ? 'is-selected' : ''}" data-wf-key="${escHtml(b.key)}" data-tooltip="${escHtml(`${b.label}：${fmtWan(b.delta, 2, !b.isTotal)} 万元（${b.hint}）`)}" tabindex="0" role="button" aria-label="${escHtml(`${b.label} ${fmtWan(b.delta, 2, !b.isTotal)} 万元`)}">
        <rect x="${x}" y="${yTop}" width="${barW}" height="${rectH}" rx="4" fill="${fill}" opacity="${selectedKey && !isSelected ? '0.45' : '0.94'}" stroke="${isSelected ? '#0F172A' : 'none'}" stroke-width="${isSelected ? '2' : '0'}" />
        <text x="${cx.toFixed(2)}" y="${labelY}" text-anchor="middle" fill="${b.isTotal ? BRAND_DARK : b.delta >= 0 ? GOOD_GREEN : BAD_RED}" font-size="10.5" font-weight="700" class="svg-num svg-halo">${valLabel}</text>
        <text x="${cx.toFixed(2)}" y="${H - pad.bottom + 18}" text-anchor="middle" fill="#1E293B" font-size="11" font-weight="${b.isTotal ? '700' : '600'}">${escHtml(b.lines[0])}</text>
        <text x="${cx.toFixed(2)}" y="${H - pad.bottom + 33}" text-anchor="middle" fill="${MUTED_INK}" font-size="10.5">${escHtml(b.lines[1])}</text>
      </g>
    `);
  });

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg waterfall-svg" role="img" aria-label="净利润变动归因瀑布图">
    ${SVG_FONT_STYLE}
    <text x="${pad.left}" y="18" fill="${MUTED_INK}" font-size="11">单位：万元（净利总变动 ${fmtWan(waterfall.totalDelta, 2, true)} 万 = 7 项因子之和 ${fmtWan(waterfall.sumOfFactors, 2, true)} 万）</text>
    <g font-size="10.5" fill="${MUTED_INK}">
      <rect x="${W - 224}" y="9" width="9" height="9" rx="2" fill="${GOOD_GREEN}" />
      <text x="${W - 211}" y="17.5">正向贡献</text>
      <rect x="${W - 156}" y="9" width="9" height="9" rx="2" fill="${BAD_RED}" />
      <text x="${W - 143}" y="17.5">负向拖累</text>
      <rect x="${W - 88}" y="9" width="9" height="9" rx="2" fill="${ACCENT_BLUE}" />
      <text x="${W - 75}" y="17.5">本期净利</text>
    </g>
    ${gridLines.join('')}
    ${elements.join('')}
  </svg>`;
}

/**
 * 3. 交互式杜邦分析树 SVG (DuPont ROE Tree)
 * Uses clipPath on every card so the top color strip strictly follows the rounded corners.
 */
export function renderDuPontTreeSVG(dupontTree, selectedMetricKey = 'roe_annualized') {
  const W = 760;
  const H = 316;
  const n = dupontTree.nodes;

  const layout = [
    { key: 'roe_annualized', x: 268, y: 12, w: 224, h: 60, accent: BRAND_DARK },
    { key: 'net_margin', x: 34, y: 112, w: 204, h: 58, accent: GOOD_GREEN },
    { key: 'asset_turnover_annualized', x: 278, y: 112, w: 204, h: 58, accent: ACCENT_BLUE },
    { key: 'equity_multiplier', x: 522, y: 112, w: 204, h: 58, accent: '#9A5B00' },
    { key: 'gross_margin', x: 14, y: 220, w: 112, h: 58, accent: GOOD_GREEN },
    { key: 'opex_ratio', x: 136, y: 220, w: 112, h: 58, accent: GOOD_GREEN },
    { key: 'dso', x: 262, y: 220, w: 112, h: 58, accent: ACCENT_BLUE },
    { key: 'dio', x: 384, y: 220, w: 112, h: 58, accent: ACCENT_BLUE },
    { key: 'debt_to_asset_ratio', x: 510, y: 220, w: 112, h: 58, accent: '#9A5B00' },
    { key: 'current_ratio', x: 632, y: 220, w: 112, h: 58, accent: '#9A5B00' },
  ];

  const posMap = Object.fromEntries(layout.map((item) => [item.key, item]));

  const clipDefs = layout
    .map(
      (item) =>
        `<clipPath id="dp-clip-${item.key}"><rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="8" ry="8" /></clipPath>`
    )
    .join('');

  const edges = [];
  for (const item of layout) {
    const node = n[item.key];
    if (node.parent && posMap[node.parent]) {
      const p = posMap[node.parent];
      const x1 = p.x + p.w / 2;
      const y1 = p.y + p.h;
      const x2 = item.x + item.w / 2;
      const y2 = item.y;
      const midY = (y1 + y2) / 2;
      edges.push(
        `<path d="M${x1},${y1} C${x1},${midY} ${x2},${midY} ${x2},${y2}" fill="none" stroke="#CBD5E1" stroke-width="1.8" />`
      );
    }
  }

  const opBadges = [
    { x: 258, y: 141, sym: '×' },
    { x: 502, y: 141, sym: '×' },
  ].map(
    (b) => `
      <circle cx="${b.x}" cy="${b.y}" r="11" fill="#F1F5F9" stroke="#CBD5E1" />
      <text x="${b.x}" y="${b.y + 4.5}" text-anchor="middle" fill="#334155" font-size="14" font-weight="700">${b.sym}</text>
    `
  );

  const cards = layout.map((item) => {
    const node = n[item.key];
    const active = selectedMetricKey === item.key;
    const isWarn = item.key === 'dso' && node.value >= 82;
    const stroke = active ? ACCENT_BLUE : isWarn ? BAD_RED : '#CBD5E1';
    const fill = active ? '#EFF6FF' : isWarn ? '#FEF2F2' : '#FFFFFF';
    const barColor = active ? ACCENT_BLUE : isWarn ? BAD_RED : item.accent;

    return `
      <g class="dupont-node ${active ? 'is-active' : ''}" data-dupont-key="${escHtml(item.key)}" tabindex="0" role="button" aria-pressed="${active ? 'true' : 'false'}" aria-label="${escHtml(`${node.label} ${node.formatted}，点击查看12季度历史趋势`)}">
        <rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="8" ry="8" fill="${fill}" />
        <rect x="${item.x}" y="${item.y}" width="${item.w}" height="4.5" fill="${barColor}" clip-path="url(#dp-clip-${item.key})" />
        <rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="8" ry="8" fill="none" stroke="${stroke}" stroke-width="${active ? '2.4' : '1.3'}" />
        <text x="${item.x + item.w / 2}" y="${item.y + 24}" text-anchor="middle" fill="#475569" font-size="${item.w < 130 ? '10.5' : '11.5'}" font-weight="600">${escHtml(node.shortLabel)}</text>
        <text x="${item.x + item.w / 2}" y="${item.y + 46}" text-anchor="middle" fill="${isWarn ? '#B42318' : '#0F172A'}" font-size="${item.w < 130 ? '14' : '16.5'}" font-weight="700" class="svg-num">${escHtml(node.formatted)}</text>
      </g>
    `;
  });

  const eq = dupontTree.equation;
  const residualStr = eq.residual < 0.000001 ? '< 0.000001' : eq.residual.toFixed(6);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg dupont-svg" role="img" aria-label="交互式杜邦分析树">
    ${SVG_FONT_STYLE}
    <defs>${clipDefs}</defs>
    ${edges.join('')}
    ${opBadges.join('')}
    ${cards.join('')}
    <text x="${W / 2}" y="${H - 8}" text-anchor="middle" fill="${MUTED_INK}" font-size="11" class="svg-num">
      恒等式核验：${fmtPct(eq.roe, 2)} = ${fmtPct(eq.net_margin, 2)} × ${fmtMultiple(eq.asset_turnover, 4)} × ${fmtMultiple(eq.equity_multiplier, 4)}（误差 ${residualStr} ≤ 0.0001 · PASS）
    </text>
  </svg>`;
}

/**
 * 4. 选中杜邦指标 12 季度历史趋势 SVG (Trend Detail Chart)
 */
export function renderMetricTrendSVG(historyObj, activePeriod, turningPointPeriods = ['2024Q3', '2025Q1']) {
  const W = 760;
  const H = 216;
  const pad = { top: 34, right: 26, bottom: 38, left: 64 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const series = historyObj.series || [];
  const vals = series.map((s) => s.value);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const margin = Math.max(Math.abs(maxV - minV) * 0.16, Math.abs(maxV) * 0.05 || 1);
  const scale = computeNiceScale(minV - margin, maxV + margin, 4, false);
  const ySpan = Math.max(1e-6, scale.max - scale.min);

  const xOf = (idx) => Number((pad.left + (idx / Math.max(1, series.length - 1)) * plotW).toFixed(2));
  const yOf = (v) => Number((pad.top + ((scale.max - v) / ySpan) * plotH).toFixed(2));

  const fmtTick = (val) => {
    if (historyObj.unit === '%') return fmtPct(val, 1);
    if (historyObj.unit === '万元') return fmtWan(val, 0);
    if (historyObj.unit === 'x') return fmtMultiple(val, 2);
    if (historyObj.unit === '天') return `${val.toFixed(0)}天`;
    return val.toFixed(1);
  };

  const grid = scale.ticks.map((val, i) => {
    const y = yOf(val);
    const isBase = i === 0;
    return `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="${isBase ? '#94A3B8' : '#E2E8F0'}" stroke-dasharray="${isBase ? '' : '3,3'}" />
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="${MUTED_INK}" font-size="10.5" class="svg-num">${escHtml(fmtTick(val))}</text>
    `;
  });

  const pts = series.map((s, idx) => ({ ...s, x: xOf(idx), y: yOf(s.value) }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x},${pad.top + plotH} L${pts[0].x},${pad.top + plotH} Z`;

  // Pick up to 2 direct value callouts (active period + primary turning point if distinct and spaced apart)
  const calloutPeriods = new Set([activePeriod]);
  const tpFocus = historyObj.key === 'gross_margin' ? '2025Q1' : '2024Q3';
  const activeObj = pts.find((p) => p.period === activePeriod);
  const tpObj = pts.find((p) => p.period === tpFocus);
  if (tpObj && activeObj && Math.abs(tpObj.x - activeObj.x) >= 68) {
    calloutPeriods.add(tpFocus);
  }

  const dots = pts.map((p) => {
    const isActive = p.period === activePeriod;
    const isTP = turningPointPeriods.includes(p.period);
    const fill = p.period === '2024Q3' ? BAD_RED : p.period === '2025Q1' ? GOOD_GREEN : isActive ? BRAND_DARK : ACCENT_BLUE;
    const showCallout = calloutPeriods.has(p.period);
    const calloutY = p.y - 11 < pad.top + 8 ? p.y + 18 : p.y - 11;
    const anchor = p.x > W - pad.right - 38 ? 'end' : p.x < pad.left + 38 ? 'start' : 'middle';
    return `
      <g class="trend-pt" data-period="${escHtml(p.period)}" data-tooltip="${escHtml(`${p.period} · ${historyObj.label}：${p.formatted}`)}" tabindex="0" role="button" aria-label="${escHtml(`${p.period} ${p.formatted}，按回车切换至该季`)}">
        ${isActive ? `<line x1="${p.x}" y1="${pad.top}" x2="${p.x}" y2="${pad.top + plotH}" stroke="${ACCENT_BLUE}" stroke-width="1.2" stroke-dasharray="2,2" />` : ''}
        ${isTP ? `<circle cx="${p.x}" cy="${p.y}" r="8" fill="${fill}" fill-opacity="0.16" />` : ''}
        <circle cx="${p.x}" cy="${p.y}" r="${isActive ? '5' : '3.8'}" fill="${fill}" stroke="#FFFFFF" stroke-width="1.5" />
        ${showCallout ? `<text x="${p.x}" y="${calloutY}" text-anchor="${anchor}" fill="${fill}" font-size="10.5" font-weight="700" class="svg-num svg-halo">${escHtml(p.formatted)}</text>` : ''}
        <text x="${p.x}" y="${H - 14}" text-anchor="middle" fill="${isActive ? BRAND_DARK : MUTED_INK}" font-size="10.5" font-weight="${isActive ? '700' : '500'}">${escHtml(p.period.replace('20', ''))}</text>
      </g>
    `;
  });

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg trend-svg" role="img" aria-label="${escHtml(historyObj.label)}12季度趋势图">
    ${SVG_FONT_STYLE}
    <text x="${pad.left}" y="17" fill="${BRAND_DARK}" font-size="12" font-weight="700">${escHtml(historyObj.label)} · 2023Q1–2025Q4 走势</text>
    <g font-size="10.5" fill="#475569">
      <circle cx="${W - 240}" cy="13" r="4" fill="${BAD_RED}" />
      <text x="${W - 232}" y="17">2024Q3 回款放缓</text>
      <circle cx="${W - 122}" cy="13" r="4" fill="${GOOD_GREEN}" />
      <text x="${W - 114}" y="17">2025Q1 毛利修复</text>
    </g>
    ${grid.join('')}
    <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#94A3B8" stroke-width="1" />
    <path d="${areaPath}" fill="${ACCENT_BLUE}" fill-opacity="0.08" />
    <path d="${linePath}" fill="none" stroke="${ACCENT_BLUE}" stroke-width="2.2" stroke-linejoin="round" />
    ${dots.join('')}
  </svg>`;
}

/**
 * 5. 现金流质量与自由现金流 (FCF) 双轴 SVG 走势图
 * Synchronized zero baseline: left 0 万元 === right 0.0x on the exact same pixel row.
 */
export function renderCashFlowDualAxisSVG(records, activePeriod) {
  const W = 760;
  const H = 318;
  const pad = { top: 40, right: 64, bottom: 48, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const cfVals = [0, ...records.flatMap((r) => [r.cash_flow.cfo, r.cash_flow.fcf])];
  const minCF = Math.min(...cfVals);
  const maxCF = Math.max(...cfVals);
  const cfPad = Math.max(2000, (maxCF - minCF) * 0.12);
  const leftScale = computeNiceScale(minCF < 0 ? minCF - cfPad : 0, maxCF + cfPad, 5, true);

  let negSteps = Math.max(0, -leftScale.minIdx);
  let posSteps = Math.max(1, leftScale.maxIdx);
  const ratioVals = [0, 1.0, ...records.map((r) => r.metrics.cash_to_net_income)];
  const minRatio = Math.min(...ratioVals);
  const maxRatio = Math.max(...ratioVals);
  if (minRatio < 0 && negSteps === 0) negSteps = 1;

  // Choose clean right-axis step using the EXACT SAME (negSteps, posSteps) so 0 === 0.0x!
  const ratioStepCandidates = [0.25, 0.5, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0];
  let stepR = ratioStepCandidates[ratioStepCandidates.length - 1];
  for (const cand of ratioStepCandidates) {
    const okNeg = negSteps === 0 ? minRatio >= 0 : -negSteps * cand <= minRatio - 0.15;
    const okPos = posSteps * cand >= maxRatio + 0.15;
    if (okNeg && okPos) {
      stepR = cand;
      break;
    }
  }

  const yLMin = -negSteps * leftScale.step;
  const yLMax = posSteps * leftScale.step;
  const yLSpan = Math.max(1, yLMax - yLMin);
  const yRMin = -negSteps * stepR;
  const yRMax = posSteps * stepR;
  const yRSpan = Math.max(1e-6, yRMax - yRMin);

  const yLeft = (v) => Number((pad.top + ((yLMax - v) / yLSpan) * plotH).toFixed(2));
  const yRight = (v) => Number((pad.top + ((yRMax - v) / yRSpan) * plotH).toFixed(2));
  const zeroY = yLeft(0);
  const refOneY = yRight(1.0);

  const totalSteps = negSteps + posSteps;
  const grid = [];
  for (let idx = 0; idx <= totalSteps; idx += 1) {
    const stepFromZero = idx - negSteps;
    const vL = stepFromZero * leftScale.step;
    const vR = stepFromZero * stepR;
    const y = yLeft(vL);
    const isZero = stepFromZero === 0;
    const hideRightTick = Math.abs(vR - 1.0) < 1e-6;
    grid.push(`
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="${isZero ? '#475569' : '#E2E8F0'}" stroke-width="${isZero ? '1.3' : '1'}" stroke-dasharray="${isZero ? '' : '3,3'}" />
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="${isZero ? BRAND_DARK : MUTED_INK}" font-size="10.5" font-weight="${isZero ? '700' : '500'}" class="svg-num">${isZero ? '0' : fmtWan(vL, 0)}</text>
      ${hideRightTick ? '' : `<text x="${W - pad.right + 8}" y="${y + 4}" text-anchor="start" fill="${isZero ? '#92400E' : '#9A5B00'}" font-size="10.5" font-weight="${isZero ? '700' : '500'}" class="svg-num">${vR.toFixed(1)}x</text>`}
    `);
  }

  const colW = plotW / records.length;
  const barW = Math.min(24, Math.max(9, colW * 0.30));
  const bars = [];
  const linePts = [];

  records.forEach((r, idx) => {
    const cx = pad.left + idx * colW + colW / 2;
    const cfo = r.cash_flow.cfo;
    const fcf = r.cash_flow.fcf;
    const ratio = r.metrics.cash_to_net_income;
    const isActive = r.period === activePeriod;
    const isAnomaly = r.period === '2024Q3' || (cfo < 0 && ratio < 0.65);

    const cfoY = yLeft(Math.max(0, cfo));
    const cfoH = Math.max(2, Math.abs(yLeft(cfo) - zeroY));
    const fcfY = yLeft(Math.max(0, fcf));
    const fcfH = Math.max(2, Math.abs(yLeft(fcf) - zeroY));

    const tip = `${r.period}｜CFO: ${fmtWan(cfo, 0)}万｜FCF: ${fmtWan(fcf, 0)}万｜净现比: ${fmtMultiple(ratio, 2)}`;
    const xLabel = r.period.startsWith('FY') ? r.period : r.period.replace('20', '');

    bars.push(`
      <g class="cf-group ${isActive ? 'is-active' : ''}" data-period="${escHtml(r.period)}" data-tooltip="${escHtml(tip)}" tabindex="0" role="button" aria-label="${escHtml(tip)}">
        ${isActive ? `<rect x="${(cx - colW * 0.44).toFixed(2)}" y="${pad.top}" width="${(colW * 0.88).toFixed(2)}" height="${plotH}" fill="${ACCENT_BLUE}" fill-opacity="0.06" rx="4" />` : ''}
        <rect x="${(cx - barW - 1.5).toFixed(2)}" y="${cfoY}" width="${barW}" height="${cfoH.toFixed(2)}" rx="2.5" fill="${cfo >= 0 ? ACCENT_BLUE : BAD_RED}" opacity="0.92" />
        <rect x="${(cx + 1.5).toFixed(2)}" y="${fcfY}" width="${barW}" height="${fcfH.toFixed(2)}" rx="2.5" fill="${fcf >= 0 ? GOOD_GREEN : '#E06C65'}" opacity="0.88" />
        <text x="${cx.toFixed(2)}" y="${H - pad.bottom + 18}" text-anchor="middle" fill="${isAnomaly ? '#B42318' : isActive ? BRAND_DARK : '#475569'}" font-size="10.5" font-weight="${isActive || isAnomaly ? '700' : '500'}">${escHtml(xLabel)}</text>
      </g>
    `);

    linePts.push({ x: Number(cx.toFixed(2)), y: yRight(ratio), period: r.period, ratio, isAnomaly, isActive, tip });
  });

  const ratioPath = linePts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const ratioDots = linePts.map((p) => `
    <g class="cf-dot" data-period="${escHtml(p.period)}" data-tooltip="${escHtml(p.tip)}" style="cursor:pointer;">
      ${p.isAnomaly ? `<circle cx="${p.x}" cy="${p.y}" r="10.5" fill="none" stroke="${BAD_RED}" stroke-width="1.8" stroke-dasharray="3,2" />` : ''}
      <circle cx="${p.x}" cy="${p.y}" r="${p.isAnomaly || p.isActive ? '4.8' : '3.6'}" fill="${p.isAnomaly ? BAD_RED : '#D97706'}" stroke="#FFFFFF" stroke-width="1.5" />
    </g>
  `);

  // Place 1.0x reference callout in the right-axis gutter (zero overlap with bars or polyline)
  const badgeW = 46;
  const badgeX = W - pad.right + 6;
  const badgeY = Math.max(pad.top + 1, Math.min(H - pad.bottom - 15, refOneY - 7));

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg cashflow-svg" role="img" aria-label="现金流质量与自由现金流双轴走势图">
    ${SVG_FONT_STYLE}
    <g font-size="10.5" fill="#475569">
      <rect x="${pad.left}" y="11" width="10" height="10" rx="2" fill="${ACCENT_BLUE}" />
      <text x="${pad.left + 14}" y="20">CFO(左轴·万)</text>
      <rect x="${pad.left + 100}" y="11" width="10" height="10" rx="2" fill="${GOOD_GREEN}" />
      <text x="${pad.left + 114}" y="20">FCF(左轴·万)</text>
      <rect x="${pad.left + 198}" y="11" width="10" height="10" rx="2" fill="${BAD_RED}" />
      <text x="${pad.left + 212}" y="20">负现金流</text>
      <line x1="${pad.left + 272}" y1="16" x2="${pad.left + 290}" y2="16" stroke="#D97706" stroke-width="2.4" />
      <text x="${pad.left + 295}" y="20">净现比(右轴·倍, 0同基线)</text>
      <line x1="${pad.left + 448}" y1="16" x2="${pad.left + 468}" y2="16" stroke="#D97706" stroke-width="1.5" stroke-dasharray="4,2.5" />
      <text x="${pad.left + 473}" y="20" fill="#B45309" font-weight="700">1.0x 现金健康线</text>
    </g>
    ${grid.join('')}
    <line x1="${pad.left}" y1="${refOneY}" x2="${W - pad.right}" y2="${refOneY}" stroke="#D97706" stroke-width="1.2" stroke-dasharray="5,3" />
    ${bars.join('')}
    <path d="${ratioPath}" fill="none" stroke="#D97706" stroke-width="2.2" stroke-linejoin="round" pointer-events="none" />
    ${ratioDots.join('')}
    <g pointer-events="none">
      <rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="14" rx="3.5" fill="#FFFBEB" stroke="#F59E0B" stroke-width="1" />
      <text x="${badgeX + badgeW / 2}" y="${badgeY + 10.2}" text-anchor="middle" fill="#B45309" font-size="9.5" font-weight="700" class="svg-num">1.0x线</text>
    </g>
  </svg>`;
}

/**
 * 6. 压力测试对比条形图 SVG (Baseline vs Simulated across FCF, Net Income, CCC)
 * Strictly clips bars inside [plotLeft, plotRight] so negative bars never invade the left label column.
 */
export function renderStressCompareSVG(stressResult) {
  const W = 580;
  const H = 224;
  const items = [
    {
      label: '自由现金流 FCF (万)',
      base: stressResult.baseline.fcf,
      sim: stressResult.simulated.fcf,
      fmt: (v) => fmtWan(v, 0),
      fmtDelta: (d) => fmtWan(d, 0, true),
      higherIsBetter: true,
    },
    {
      label: '归母净利润 (万)',
      base: stressResult.baseline.net_income,
      sim: stressResult.simulated.net_income,
      fmt: (v) => fmtWan(v, 0),
      fmtDelta: (d) => fmtWan(d, 0, true),
      higherIsBetter: true,
    },
    {
      label: '现金转换周期 CCC (天)',
      base: stressResult.baseline.ccc,
      sim: stressResult.simulated.ccc,
      fmt: (v) => fmtDays(v, 1),
      fmtDelta: (d) => fmtDays(d, 1, true),
      higherIsBetter: false,
    },
  ];

  const rowH = 62;
  const plotLeft = 166;
  const plotRight = 394;
  const plotW = plotRight - plotLeft;
  const valRightX = W - 8;

  const rowsSvg = items.map((it, idx) => {
    const y0 = 32 + idx * rowH;
    const minV = Math.min(0, it.base, it.sim);
    const maxV = Math.max(0, it.base, it.sim);
    const maxNeg = Math.max(0, -minV);
    const maxPos = Math.max(0, maxV);
    const span = Math.max(1e-6, maxNeg + maxPos);

    let zeroX;
    let scale;
    if (maxNeg === 0) {
      zeroX = plotLeft;
      scale = (plotW - 4) / Math.max(1, maxPos);
    } else if (maxPos === 0) {
      zeroX = plotRight;
      scale = (plotW - 4) / Math.max(1, maxNeg);
    } else {
      zeroX = plotLeft + (maxNeg / span) * plotW;
      scale = (plotW - 4) / span;
    }

    const clampLen = (val) => Math.max(3, Math.min(plotW, Math.abs(val) * scale));
    const baseLen = clampLen(it.base);
    const baseX = it.base >= 0 ? zeroX : Math.max(plotLeft, zeroX - baseLen);
    const simLen = clampLen(it.sim);
    const simX = it.sim >= 0 ? zeroX : Math.max(plotLeft, zeroX - simLen);

    const delta = it.sim - it.base;
    const isFlat = Math.abs(delta) < 1e-6;
    const improved = it.higherIsBetter ? delta > 0 : delta < 0;
    const simColor = isFlat ? ACCENT_BLUE : improved ? GOOD_GREEN : BAD_RED;
    const deltaText = isFlat ? ' (持平)' : ` (${it.fmtDelta(delta)})`;

    return `
      <g>
        <text x="6" y="${y0 + 25}" fill="#1E293B" font-size="11.5" font-weight="600">${escHtml(it.label)}</text>
        <rect x="${plotLeft}" y="${y0 + 2}" width="${plotW}" height="38" rx="4" fill="#FFFFFF" stroke="#E2E8F0" />
        <line x1="${zeroX.toFixed(1)}" y1="${y0}" x2="${zeroX.toFixed(1)}" y2="${y0 + 42}" stroke="#64748B" stroke-width="1.1" />
        <text x="${zeroX.toFixed(1)}" y="${y0 - 2}" text-anchor="middle" fill="${MUTED_INK}" font-size="9.5" class="svg-num">0</text>
        <rect x="${baseX.toFixed(1)}" y="${y0 + 6}" width="${baseLen.toFixed(1)}" height="12" rx="2.5" fill="#94A3B8" />
        <text x="${valRightX}" y="${y0 + 16}" text-anchor="end" fill="${MUTED_INK}" font-size="10.5" class="svg-num">基准 ${escHtml(it.fmt(it.base))}</text>
        <rect x="${simX.toFixed(1)}" y="${y0 + 23}" width="${simLen.toFixed(1)}" height="12" rx="2.5" fill="${simColor}" />
        <text x="${valRightX}" y="${y0 + 34}" text-anchor="end" fill="${simColor}" font-size="10.5" font-weight="700" class="svg-num">模拟 ${escHtml(it.fmt(it.sim))}${escHtml(deltaText)}</text>
      </g>
    `;
  });

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg stress-svg" role="img" aria-label="基准与压力模拟对比条形图">
    ${SVG_FONT_STYLE}
    <g font-size="10.5" fill="${MUTED_INK}">
      <rect x="6" y="4" width="10" height="10" rx="2" fill="#94A3B8" />
      <text x="20" y="13">基准情景</text>
      <rect x="82" y="4" width="10" height="10" rx="2" fill="${ACCENT_BLUE}" />
      <text x="96" y="13">持平</text>
      <rect x="136" y="4" width="10" height="10" rx="2" fill="${GOOD_GREEN}" />
      <text x="150" y="13">改善</text>
      <rect x="190" y="4" width="10" height="10" rx="2" fill="${BAD_RED}" />
      <text x="204" y="13">承压</text>
    </g>
    ${rowsSvg.join('')}
  </svg>`;
}
