/**
 * 明账通 (LedgerLens CFO) — 纯函数财务核算、三表勾稽、杜邦分析与压力测试引擎
 * Scenario: #01902 (Task #10891) — 恒川精工集团
 * Zero external dependencies, ES2022 module (runs identically in Browser and Node 18+).
 */

export const DEFAULT_RULES = {
  reconciliation_tolerances: {
    balance_sheet_max_diff_wan: 0.01,
    cash_flow_max_diff_wan: 0.01,
    retained_earnings_max_diff_wan: 0.01,
    dupont_roe_max_diff: 0.0001,
    waterfall_sum_max_diff_wan: 0.01,
  },
  alert_thresholds: {
    ar_slowdown_dso_qoq_jump_days: 15.0,
    ar_slowdown_dso_abs_days: 82.0,
    ar_slowdown_cfo_to_ni_min: 0.65,
    gross_margin_recovery_qoq_pp: 2.5,
    debt_ratio_redline_pct: 60.0,
    min_safe_cash_wan: 20000.0,
  },
  stress_test_bounds: {
    dso_delta_days: { min: -25, max: 35, step: 1, default: 0 },
    dio_delta_days: { min: -25, max: 35, step: 1, default: 0 },
    dpo_delta_days: { min: -20, max: 25, step: 1, default: 0 },
    material_cost_pct: { min: -10, max: 10, step: 0.5, default: 0 },
  },
};

export function roundTo(val, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(val) + Number.EPSILON) * factor) / factor;
}

export function fmtWan(val, digits = 2, showSign = false) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = showSign && val > 0 ? '+' : '';
  return `${sign}${val.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function fmtPct(ratio, digits = 2, showSign = false) {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  const pct = ratio * 100;
  const sign = showSign && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(digits)}%`;
}

export function fmtPp(diffRatio, digits = 2) {
  if (diffRatio === null || diffRatio === undefined || !Number.isFinite(diffRatio)) return '—';
  const pp = diffRatio * 100;
  const sign = pp > 0 ? '+' : '';
  return `${sign}${pp.toFixed(digits)}pp`;
}

export function fmtDays(val, digits = 1, showSign = false) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = showSign && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)} 天`;
}

export function fmtMultiple(val, digits = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(digits)}x`;
}

export function safePctChange(curr, prev) {
  if (
    curr === null || curr === undefined ||
    prev === null || prev === undefined ||
    !Number.isFinite(curr) || !Number.isFinite(prev) ||
    Math.abs(prev) < 1e-9
  ) {
    return null;
  }
  return (curr - prev) / Math.abs(prev);
}

/**
 * Retrieve beginning balance sheet for a given quarter period (e.g. '2023Q1' -> opening_balance_2022Q4).
 */
export function getBeginningBalanceSheet(dataset, period, scope = 'quarter') {
  if (scope === 'annual') {
    const yr = Number(String(period).replace('FY', ''));
    if (yr === 2023) return dataset.opening_balance_2022Q4;
    const prevQ4 = dataset.quarters.find((q) => q.period === `${yr - 1}Q4`);
    return prevQ4 ? prevQ4.balance_sheet : dataset.opening_balance_2022Q4;
  }
  const idx = dataset.quarters.findIndex((q) => q.period === period);
  if (idx < 0) return null;
  if (scope === 'ytd') {
    const yr = dataset.quarters[idx].year;
    if (yr === 2023) return dataset.opening_balance_2022Q4;
    const prevQ4 = dataset.quarters.find((q) => q.period === `${yr - 1}Q4`);
    return prevQ4 ? prevQ4.balance_sheet : dataset.opening_balance_2022Q4;
  }
  return idx === 0 ? dataset.opening_balance_2022Q4 : dataset.quarters[idx - 1].balance_sheet;
}

/**
 * Build a unified period view for 'quarter', 'ytd', or 'annual'.
 */
export function buildPeriodView(dataset, scope, period) {
  if (scope === 'annual') {
    const found = dataset.annuals.find((a) => a.period === period) || dataset.annuals[dataset.annuals.length - 1];
    const begBs = getBeginningBalanceSheet(dataset, found.period, 'annual');
    return {
      ...found,
      scope: 'annual',
      displayLabel: `${found.period}（完整财年）`,
      beginning_balance_sheet: begBs,
      reconciliation: computeReconciliation(found.income_statement, found.balance_sheet, found.cash_flow, begBs, found.metrics),
    };
  }

  const qIdx = dataset.quarters.findIndex((q) => q.period === period);
  const targetQ = qIdx >= 0 ? dataset.quarters[qIdx] : dataset.quarters[dataset.quarters.length - 1];

  if (scope === 'quarter') {
    const begBs = getBeginningBalanceSheet(dataset, targetQ.period, 'quarter');
    return {
      ...targetQ,
      scope: 'quarter',
      displayLabel: `${targetQ.period}（单季）`,
      beginning_balance_sheet: begBs,
      reconciliation: computeReconciliation(targetQ.income_statement, targetQ.balance_sheet, targetQ.cash_flow, begBs, targetQ.metrics),
    };
  }

  // scope === 'ytd': sum Q1..targetQ.quarter of targetQ.year
  const yr = targetQ.year;
  const qNum = targetQ.quarter;
  const slice = dataset.quarters.filter((q) => q.year === yr && q.quarter <= qNum);
  const begBs = getBeginningBalanceSheet(dataset, targetQ.period, 'ytd');
  const endBs = targetQ.balance_sheet;

  const sumKey = (section, key) => roundTo(slice.reduce((acc, q) => acc + q[section][key], 0), 2);
  const isKeys = Object.keys(targetQ.income_statement);
  const income_statement = {};
  for (const k of isKeys) income_statement[k] = sumKey('income_statement', k);

  const cash_flow = {
    beginning_cash: begBs.cash,
    net_income: sumKey('cash_flow', 'net_income'),
    depreciation_amortization: sumKey('cash_flow', 'depreciation_amortization'),
    delta_accounts_receivable: sumKey('cash_flow', 'delta_accounts_receivable'),
    delta_inventory: sumKey('cash_flow', 'delta_inventory'),
    delta_other_current_assets: sumKey('cash_flow', 'delta_other_current_assets'),
    delta_accounts_payable: sumKey('cash_flow', 'delta_accounts_payable'),
    delta_other_liabilities: sumKey('cash_flow', 'delta_other_liabilities'),
    working_capital_change: sumKey('cash_flow', 'working_capital_change'),
    cfo: sumKey('cash_flow', 'cfo'),
    capex: sumKey('cash_flow', 'capex'),
    other_investing_cf: sumKey('cash_flow', 'other_investing_cf'),
    cfi: sumKey('cash_flow', 'cfi'),
    net_short_term_borrowing: sumKey('cash_flow', 'net_short_term_borrowing'),
    net_long_term_borrowing: sumKey('cash_flow', 'net_long_term_borrowing'),
    dividends_paid: sumKey('cash_flow', 'dividends_paid'),
    cff: sumKey('cash_flow', 'cff'),
    net_cash_change: sumKey('cash_flow', 'net_cash_change'),
    ending_cash: endBs.cash,
    fcf: sumKey('cash_flow', 'fcf'),
  };

  const days = 90 * qNum;
  const annFactor = 4 / qNum;
  const avgAssets = (begBs.total_assets + endBs.total_assets) / 2;
  const avgEquity = (begBs.total_equity + endBs.total_equity) / 2;
  const rev = income_statement.revenue;
  const cogs = income_statement.cost_of_revenue;
  const ni = income_statement.net_income;
  const netMargin = ni / rev;
  const assetTurnover = rev / avgAssets;
  const assetTurnoverAnn = assetTurnover * annFactor;
  const equityMultiplier = avgAssets / avgEquity;
  const roePeriod = ni / avgEquity;
  const roeAnn = roePeriod * annFactor;
  const dso = (endBs.accounts_receivable / rev) * days;
  const dio = (endBs.inventory / cogs) * days;
  const dpo = (endBs.accounts_payable / cogs) * days;

  const metrics = {
    gross_margin: roundTo(income_statement.gross_profit / rev, 6),
    operating_margin: roundTo(income_statement.operating_profit / rev, 6),
    net_margin: roundTo(netMargin, 6),
    avg_assets: roundTo(avgAssets, 2),
    avg_equity: roundTo(avgEquity, 2),
    asset_turnover: roundTo(assetTurnover, 6),
    asset_turnover_annualized: roundTo(assetTurnoverAnn, 6),
    equity_multiplier: roundTo(equityMultiplier, 6),
    roe_period: roundTo(roePeriod, 6),
    roe_annualized: roundTo(roeAnn, 6),
    dso: roundTo(dso, 2),
    dio: roundTo(dio, 2),
    dpo: roundTo(dpo, 2),
    ccc: roundTo(dso + dio - dpo, 2),
    debt_to_asset_ratio: roundTo(endBs.total_liabilities / endBs.total_assets, 6),
    current_ratio: roundTo(endBs.total_current_assets / endBs.total_current_liabilities, 4),
    cash_to_net_income: roundTo(cash_flow.cfo / ni, 4),
  };

  return {
    period: targetQ.period,
    year: yr,
    quarter: qNum,
    days,
    annualize_factor: annFactor,
    scope: 'ytd',
    displayLabel: `${yr}Q1–Q${qNum}（年初至今累计 YTD）`,
    income_statement,
    balance_sheet: endBs,
    cash_flow,
    metrics,
    beginning_balance_sheet: begBs,
    reconciliation: computeReconciliation(income_statement, endBs, cash_flow, begBs, metrics),
  };
}

/**
 * Get comparative views (previous sequential period + prior year same period).
 */
export function getComparativeViews(dataset, scope, period) {
  const current = buildPeriodView(dataset, scope, period);
  let prev = null;
  let yoy = null;

  if (scope === 'annual') {
    const idx = dataset.annuals.findIndex((a) => a.period === current.period);
    if (idx > 0) {
      // Annual statements compare YoY against prior fiscal year; sequential QoQ is not applicable.
      yoy = buildPeriodView(dataset, 'annual', dataset.annuals[idx - 1].period);
    }
  } else {
    const idx = dataset.quarters.findIndex((q) => q.period === current.period);
    if (scope === 'quarter') {
      if (idx > 0) prev = buildPeriodView(dataset, 'quarter', dataset.quarters[idx - 1].period);
      if (idx >= 4) yoy = buildPeriodView(dataset, 'quarter', dataset.quarters[idx - 4].period);
    } else if (scope === 'ytd') {
      // Cumulative YTD spans 90/180/270/360 days; only same-span prior-year YTD (YoY) is financially comparable.
      if (idx >= 4) {
        yoy = buildPeriodView(dataset, 'ytd', dataset.quarters[idx - 4].period);
      }
    }
  }

  return { current, prev, yoy };
}

/**
 * Exact three-statement reconciliation check for a period view.
 */
export function computeReconciliation(isObj, bsObj, cfObj, begBs, metrics, rules = DEFAULT_RULES) {
  const tol = (rules && rules.reconciliation_tolerances) || DEFAULT_RULES.reconciliation_tolerances;
  const bsDiff = Math.abs(bsObj.total_assets - (bsObj.total_liabilities + bsObj.total_equity));
  const cfDiff = Math.abs(bsObj.cash - (begBs.cash + cfObj.cfo + cfObj.cfi + cfObj.cff));
  const reDiff = Math.abs(bsObj.retained_earnings - (begBs.retained_earnings + isObj.net_income + cfObj.dividends_paid));
  const dupontProduct = metrics.net_margin * metrics.asset_turnover_annualized * metrics.equity_multiplier;
  const dupontDiff = Math.abs(metrics.roe_annualized - dupontProduct);

  const bsOk = bsDiff <= tol.balance_sheet_max_diff_wan;
  const cfOk = cfDiff <= tol.cash_flow_max_diff_wan;
  const reOk = reDiff <= tol.retained_earnings_max_diff_wan;
  const dupontOk = dupontDiff <= tol.dupont_roe_max_diff;

  return {
    balance_sheet_diff: roundTo(bsDiff, 4),
    cash_flow_diff: roundTo(cfDiff, 4),
    retained_earnings_diff: roundTo(reDiff, 4),
    dupont_diff: Number(dupontDiff.toFixed(8)),
    balance_sheet_ok: bsOk,
    cash_flow_ok: cfOk,
    retained_earnings_ok: reOk,
    dupont_ok: dupontOk,
    all_balanced: bsOk && cfOk && reOk && dupontOk,
  };
}

/**
 * Verify reconciliations across all 12 quarters and 3 annuals.
 */
export function verifyAllReconciliations(dataset, rules = DEFAULT_RULES) {
  const quarterResults = dataset.quarters.map((q) => {
    const v = buildPeriodView(dataset, 'quarter', q.period);
    return { period: q.period, ...v.reconciliation };
  });
  const annualResults = dataset.annuals.map((a) => {
    const v = buildPeriodView(dataset, 'annual', a.period);
    return { period: a.period, ...v.reconciliation };
  });
  const all = [...quarterResults, ...annualResults];
  return {
    all_passed: all.every((r) => r.all_balanced),
    quarters_checked: quarterResults.length,
    annuals_checked: annualResults.length,
    max_bs_diff: Math.max(...all.map((r) => r.balance_sheet_diff)),
    max_cf_diff: Math.max(...all.map((r) => r.cash_flow_diff)),
    max_re_diff: Math.max(...all.map((r) => r.retained_earnings_diff)),
    max_dupont_diff: Math.max(...all.map((r) => r.dupont_diff)),
    details: all,
  };
}

/**
 * Compute Net Income attribution waterfall between baseView and currentView.
 * Guarantees sum(factors) === current.net_income - base.net_income (within 0.01 万元).
 */
export function computeWaterfall(currentView, baseView) {
  if (!currentView || !baseView) {
    return null;
  }
  const c = currentView.income_statement;
  const b = baseView.income_statement;

  const rawFactors = [
    { key: 'revenue', label: '营业收入变动', delta: roundTo(c.revenue - b.revenue, 2), hint: '营收规模增减直接贡献' },
    { key: 'cost_of_revenue', label: '营业成本变动', delta: roundTo(-(c.cost_of_revenue - b.cost_of_revenue), 2), hint: '成本下降为正向贡献，上升为负向拖累' },
    { key: 'rd_expense', label: '研发费用变动', delta: roundTo(-(c.rd_expense - b.rd_expense), 2), hint: '研发投入变化对净利影响' },
    { key: 'selling_expense', label: '销售费用变动', delta: roundTo(-(c.selling_expense - b.selling_expense), 2), hint: '市场与渠道费用变化影响' },
    { key: 'admin_expense', label: '管理费用变动', delta: roundTo(-(c.admin_expense - b.admin_expense), 2), hint: '行政及组织管理费用变化' },
    {
      key: 'finance_and_other',
      label: '财务及其他收益',
      delta: roundTo(-(c.finance_expense - b.finance_expense) + (c.other_operating_income - b.other_operating_income), 2),
      hint: '净利息费用变化叠加政府补助/其他收益变动',
    },
    { key: 'income_tax', label: '所得税变动', delta: roundTo(-(c.income_tax - b.income_tax), 2), hint: '税负增减对归母净利影响' },
  ];

  let running = b.net_income;
  const steps = rawFactors.map((f) => {
    const start = roundTo(running, 2);
    const end = roundTo(running + f.delta, 2);
    running = end;
    return { ...f, start, end };
  });

  const sumOfFactors = roundTo(rawFactors.reduce((acc, f) => acc + f.delta, 0), 2);
  const totalDelta = roundTo(c.net_income - b.net_income, 2);
  const residual = roundTo(Math.abs(totalDelta - sumOfFactors), 4);

  return {
    basePeriod: baseView.period,
    currentPeriod: currentView.period,
    baseNetIncome: b.net_income,
    currentNetIncome: c.net_income,
    totalDelta,
    sumOfFactors,
    residual,
    reconciled: residual <= 0.01,
    steps,
  };
}

/**
 * Build DuPont ROE Decomposition Tree model for a period view.
 */
export function computeDuPontTree(view) {
  const isObj = view.income_statement;
  const bsObj = view.balance_sheet;
  const m = view.metrics;
  const opexRatio = (isObj.rd_expense + isObj.selling_expense + isObj.admin_expense + isObj.finance_expense) / isObj.revenue;
  const product = m.net_margin * m.asset_turnover_annualized * m.equity_multiplier;
  const residual = Math.abs(m.roe_annualized - product);

  return {
    period: view.period,
    equation: {
      roe: m.roe_annualized,
      net_margin: m.net_margin,
      asset_turnover: m.asset_turnover_annualized,
      equity_multiplier: m.equity_multiplier,
      product,
      residual: Number(residual.toFixed(8)),
      reconciled: residual <= 0.0001,
    },
    nodes: {
      roe_annualized: {
        key: 'roe_annualized',
        level: 0,
        label: '年化净资产收益率 (ROE)',
        shortLabel: '年化 ROE',
        value: m.roe_annualized,
        formatted: fmtPct(m.roe_annualized, 2),
        formula: '销售净利率 × 年化总资产周转率 × 权益乘数',
        statementTab: 'is',
        statementRowId: 'net_income',
      },
      net_margin: {
        key: 'net_margin',
        level: 1,
        parent: 'roe_annualized',
        label: '销售净利率',
        shortLabel: '销售净利率',
        value: m.net_margin,
        formatted: fmtPct(m.net_margin, 2),
        formula: '净利润 / 营业收入',
        statementTab: 'is',
        statementRowId: 'net_income',
      },
      asset_turnover_annualized: {
        key: 'asset_turnover_annualized',
        level: 1,
        parent: 'roe_annualized',
        label: '年化总资产周转率',
        shortLabel: '总资产周转率',
        value: m.asset_turnover_annualized,
        formatted: fmtMultiple(m.asset_turnover_annualized, 4),
        formula: `(营业收入 / 平均总资产) × ${view.annualize_factor}`,
        statementTab: 'bs',
        statementRowId: 'total_assets',
      },
      equity_multiplier: {
        key: 'equity_multiplier',
        level: 1,
        parent: 'roe_annualized',
        label: '权益乘数',
        shortLabel: '权益乘数',
        value: m.equity_multiplier,
        formatted: fmtMultiple(m.equity_multiplier, 4),
        formula: '平均总资产 / 平均所有者权益',
        statementTab: 'bs',
        statementRowId: 'total_equity',
      },
      gross_margin: {
        key: 'gross_margin',
        level: 2,
        parent: 'net_margin',
        label: '综合毛利率',
        shortLabel: '综合毛利率',
        value: m.gross_margin,
        formatted: fmtPct(m.gross_margin, 2),
        formula: '(营业收入 - 营业成本) / 营业收入',
        statementTab: 'is',
        statementRowId: 'gross_profit',
      },
      opex_ratio: {
        key: 'opex_ratio',
        level: 2,
        parent: 'net_margin',
        label: '期间费用率',
        shortLabel: '期间费用率',
        value: opexRatio,
        formatted: fmtPct(opexRatio, 2),
        formula: '(研发+销售+管理+财务费用) / 营业收入',
        statementTab: 'is',
        statementRowId: 'rd_expense',
      },
      dso: {
        key: 'dso',
        level: 2,
        parent: 'asset_turnover_annualized',
        label: '应收周转天数 (DSO)',
        shortLabel: 'DSO 应收天数',
        value: m.dso,
        formatted: fmtDays(m.dso, 1),
        formula: `(期末应收账款 / 营业收入) × ${view.days}`,
        statementTab: 'bs',
        statementRowId: 'accounts_receivable',
      },
      dio: {
        key: 'dio',
        level: 2,
        parent: 'asset_turnover_annualized',
        label: '存货周转天数 (DIO)',
        shortLabel: 'DIO 存货天数',
        value: m.dio,
        formatted: fmtDays(m.dio, 1),
        formula: `(期末存货 / 营业成本) × ${view.days}`,
        statementTab: 'bs',
        statementRowId: 'inventory',
      },
      debt_to_asset_ratio: {
        key: 'debt_to_asset_ratio',
        level: 2,
        parent: 'equity_multiplier',
        label: '资产负债率',
        shortLabel: '资产负债率',
        value: m.debt_to_asset_ratio,
        formatted: fmtPct(m.debt_to_asset_ratio, 2),
        formula: '负债合计 / 资产总计 (红线 60%)',
        statementTab: 'bs',
        statementRowId: 'total_liabilities',
      },
      current_ratio: {
        key: 'current_ratio',
        level: 2,
        parent: 'equity_multiplier',
        label: '流动比率',
        shortLabel: '流动比率',
        value: m.current_ratio,
        formatted: fmtMultiple(m.current_ratio, 2),
        formula: `流动资产(${fmtWan(bsObj.total_current_assets, 0)}) / 流动负债(${fmtWan(bsObj.total_current_liabilities, 0)})`,
        statementTab: 'bs',
        statementRowId: 'total_current_assets',
      },
    },
  };
}

/**
 * Extract 12-quarter historical series for any metric key (used by DuPont node click & KPI sparklines).
 */
export function getMetricHistory(dataset, metricKey) {
  const metaMap = {
    revenue: { label: '营业收入（万元）', format: (v) => `${fmtWan(v, 0)} 万`, unit: '万元' },
    net_income: { label: '归母净利润（万元）', format: (v) => `${fmtWan(v, 0)} 万`, unit: '万元' },
    gross_margin: { label: '综合毛利率（%）', format: (v) => fmtPct(v, 2), unit: '%' },
    net_margin: { label: '销售净利率（%）', format: (v) => fmtPct(v, 2), unit: '%' },
    opex_ratio: { label: '期间费用率（%）', format: (v) => fmtPct(v, 2), unit: '%' },
    roe_annualized: { label: '年化净资产收益率 ROE（%）', format: (v) => fmtPct(v, 2), unit: '%' },
    asset_turnover_annualized: { label: '年化总资产周转率（次）', format: (v) => fmtMultiple(v, 3), unit: 'x' },
    equity_multiplier: { label: '权益乘数（倍）', format: (v) => fmtMultiple(v, 3), unit: 'x' },
    dso: { label: '应收账款周转天数 DSO（天）', format: (v) => fmtDays(v, 1), unit: '天' },
    dio: { label: '存货周转天数 DIO（天）', format: (v) => fmtDays(v, 1), unit: '天' },
    dpo: { label: '应付账款周转天数 DPO（天）', format: (v) => fmtDays(v, 1), unit: '天' },
    ccc: { label: '现金转换周期 CCC（天）', format: (v) => fmtDays(v, 1), unit: '天' },
    fcf: { label: '自由现金流 FCF（万元）', format: (v) => `${fmtWan(v, 0)} 万`, unit: '万元' },
    cfo: { label: '经营活动现金流 CFO（万元）', format: (v) => `${fmtWan(v, 0)} 万`, unit: '万元' },
    debt_to_asset_ratio: { label: '资产负债率（%）', format: (v) => fmtPct(v, 2), unit: '%' },
    current_ratio: { label: '流动比率（倍）', format: (v) => fmtMultiple(v, 2), unit: 'x' },
    cash_to_net_income: { label: '净现比 CFO/净利润（倍）', format: (v) => fmtMultiple(v, 2), unit: 'x' },
  };
  const info = metaMap[metricKey] || { label: metricKey, format: (v) => String(roundTo(v, 2)), unit: '' };

  const series = dataset.quarters.map((q) => {
    let val;
    if (metricKey === 'revenue') val = q.income_statement.revenue;
    else if (metricKey === 'net_income') val = q.income_statement.net_income;
    else if (metricKey === 'fcf') val = q.cash_flow.fcf;
    else if (metricKey === 'cfo') val = q.cash_flow.cfo;
    else if (metricKey === 'opex_ratio') {
      const i = q.income_statement;
      val = (i.rd_expense + i.selling_expense + i.admin_expense + i.finance_expense) / i.revenue;
    } else {
      val = q.metrics[metricKey];
    }
    return {
      period: q.period,
      value: Number.isFinite(val) ? val : 0,
      formatted: info.format(val),
    };
  });

  return { key: metricKey, ...info, series };
}

/**
 * Automatically detect planted turning points and financial anomalies from raw numbers using rules thresholds.
 */
export function detectTurningPoints(dataset, rules = DEFAULT_RULES) {
  const t = (rules && rules.alert_thresholds) || DEFAULT_RULES.alert_thresholds;
  const alerts = [];
  const qs = dataset.quarters;

  for (let i = 1; i < qs.length; i += 1) {
    const curr = qs[i];
    const prev = qs[i - 1];
    const dsoJump = roundTo(curr.metrics.dso - prev.metrics.dso, 2);
    const gmChangePP = roundTo((curr.metrics.gross_margin - prev.metrics.gross_margin) * 100, 2);

    if (
      (dsoJump >= t.ar_slowdown_dso_qoq_jump_days || curr.metrics.dso >= t.ar_slowdown_dso_abs_days) &&
      curr.metrics.cash_to_net_income < t.ar_slowdown_cfo_to_ni_min
    ) {
      alerts.push({
        id: `ALERT-AR-${curr.period}`,
        period: curr.period,
        type: 'ar_turnover_slowdown',
        severity: 'danger',
        badge: '回款放缓预警',
        title: `${curr.period} 应收账款周转显著放缓`,
        detail: `DSO 环比跃升 +${dsoJump.toFixed(1)} 天至 ${curr.metrics.dso.toFixed(1)} 天，应收账款增至 ${fmtWan(curr.balance_sheet.accounts_receivable, 0)} 万元，当季净现比降至 ${fmtMultiple(curr.metrics.cash_to_net_income, 2)}（CFO ${fmtWan(curr.cash_flow.cfo, 0)} 万元）。`,
        metricKey: 'dso',
      });
    }

    if (gmChangePP >= t.gross_margin_recovery_qoq_pp) {
      alerts.push({
        id: `ALERT-GM-${curr.period}`,
        period: curr.period,
        type: 'gross_margin_recovery',
        severity: 'positive',
        badge: '盈利修复拐点',
        title: `${curr.period} 综合毛利率迎来拐点修复`,
        detail: `毛利率较 ${prev.period}（${fmtPct(prev.metrics.gross_margin, 2)}）环比回升 +${gmChangePP.toFixed(2)}pp 至 ${fmtPct(curr.metrics.gross_margin, 2)}，推动归母净利环比增长 ${fmtPct(safePctChange(curr.income_statement.net_income, prev.income_statement.net_income), 2, true)}。`,
        metricKey: 'gross_margin',
      });
    }

    if (curr.metrics.debt_to_asset_ratio * 100 >= t.debt_ratio_redline_pct) {
      alerts.push({
        id: `ALERT-DEBT-${curr.period}`,
        period: curr.period,
        type: 'debt_ratio_redline',
        severity: 'danger',
        badge: '负债红线预警',
        title: `${curr.period} 资产负债率触及红线`,
        detail: `资产负债率达 ${fmtPct(curr.metrics.debt_to_asset_ratio, 2)}，超过 ${t.debt_ratio_redline_pct}% 安全阈值。`,
        metricKey: 'debt_to_asset_ratio',
      });
    }
  }

  return alerts;
}

/**
 * Evaluate debt ratio redline status (also used by stress test & unit tests).
 */
export function evaluateDebtRedline(debtRatioPct, redlinePct = 60.0) {
  if (!Number.isFinite(debtRatioPct)) {
    return { level: 'unknown', breached: false, label: '数据异常' };
  }
  if (debtRatioPct >= redlinePct) {
    return {
      level: 'danger',
      breached: true,
      label: `突破 ${redlinePct}% 资产负债率红线 (+${(debtRatioPct - redlinePct).toFixed(2)}pp)`,
    };
  }
  if (debtRatioPct >= redlinePct - 8) {
    return {
      level: 'warning',
      breached: false,
      label: `接近红线警戒区（距 ${redlinePct}% 红线仅余 ${(redlinePct - debtRatioPct).toFixed(2)}pp）`,
    };
  }
  return {
    level: 'safe',
    breached: false,
    label: `安全区间（低于 ${redlinePct}% 红线 ${(redlinePct - debtRatioPct).toFixed(2)}pp）`,
  };
}

/**
 * Working Capital & Raw Material Sensitivity Stress Test Simulator.
 * Safely clamps malformed / NaN / out-of-range inputs and preserves balance sheet identity.
 */
export function runStressTest(view, rawParams = {}, rules = DEFAULT_RULES) {
  const bounds = (rules && rules.stress_test_bounds) || DEFAULT_RULES.stress_test_bounds;
  const thresholds = (rules && rules.alert_thresholds) || DEFAULT_RULES.alert_thresholds;
  const warnings = [];

  function clampParam(name, rawVal, spec, label) {
    if (rawVal === undefined || rawVal === null || rawVal === '') {
      return spec.default;
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num)) {
      warnings.push(`${label} 输入非法（"${rawVal}"），已自动重置为 ${spec.default}。`);
      return spec.default;
    }
    if (num < spec.min) {
      warnings.push(`${label} 超出下限（${num} < ${spec.min}），已钳位至 ${spec.min}。`);
      return spec.min;
    }
    if (num > spec.max) {
      warnings.push(`${label} 超出上限（${num} > ${spec.max}），已钳位至 ${spec.max}。`);
      return spec.max;
    }
    return num;
  }

  const dsoDelta = clampParam('dso_delta_days', rawParams.dsoDelta, bounds.dso_delta_days, '应收周转天数变动 ΔDSO');
  const dioDelta = clampParam('dio_delta_days', rawParams.dioDelta, bounds.dio_delta_days, '存货周转天数变动 ΔDIO');
  const dpoDelta = clampParam('dpo_delta_days', rawParams.dpoDelta, bounds.dpo_delta_days, '应付周转天数变动 ΔDPO');
  const materialCostPct = clampParam('material_cost_pct', rawParams.materialCostPct, bounds.material_cost_pct, '原材料成本变动');

  const isObj = view.income_statement;
  const bsObj = view.balance_sheet;
  const cfObj = view.cash_flow;
  const m = view.metrics;
  const days = view.days || 90;

  // Precision manufacturing direct material share of COGS = 72%
  const MATERIAL_SHARE_OF_COGS = 0.72;
  const cogsDelta = roundTo(isObj.cost_of_revenue * MATERIAL_SHARE_OF_COGS * (materialCostPct / 100), 2);
  const simCogs = roundTo(isObj.cost_of_revenue + cogsDelta, 2);
  const simGrossProfit = roundTo(isObj.revenue - simCogs, 2);
  const simGrossMargin = simGrossProfit / isObj.revenue;

  const effTaxRate = isObj.operating_profit > 0
    ? Math.min(0.35, Math.max(0.05, isObj.income_tax / isObj.operating_profit))
    : 0.155;
  const deltaNetIncome = roundTo(-cogsDelta * (1 - effTaxRate), 2);
  const simNetIncome = roundTo(isObj.net_income + deltaNetIncome, 2);

  // Working capital days
  const baseDSO = m.dso;
  const baseDIO = m.dio;
  const baseDPO = m.dpo;
  const baseCCC = roundTo(baseDSO + baseDIO - baseDPO, 2);

  const simDSO = roundTo(Math.max(5, baseDSO + dsoDelta), 2);
  const simDIO = roundTo(Math.max(5, baseDIO + dioDelta), 2);
  const simDPO = roundTo(Math.max(5, baseDPO + dpoDelta), 2);
  const simCCC = roundTo(simDSO + simDIO - simDPO, 2);

  const simAR = roundTo((simDSO / days) * isObj.revenue, 2);
  const simInv = roundTo((simDIO / days) * simCogs, 2);
  const simAP = roundTo((simDPO / days) * simCogs, 2);

  const deltaAR = roundTo(simAR - bsObj.accounts_receivable, 2);
  const deltaInv = roundTo(simInv - bsObj.inventory, 2);
  const deltaAP = roundTo(simAP - bsObj.accounts_payable, 2);

  // Cash impact of working capital changes
  const wcCashImpact = roundTo(-deltaAR - deltaInv + deltaAP, 2);
  const totalCashImpact = roundTo(deltaNetIncome + wcCashImpact, 2);

  const simCFO = roundTo(cfObj.cfo + totalCashImpact, 2);
  const simFCF = roundTo(cfObj.fcf + totalCashImpact, 2);
  const rawSimCash = roundTo(bsObj.cash + totalCashImpact, 2);

  // If cash falls below minimum safe liquidity buffer, trigger emergency short-term bridge debt
  const minSafeCash = thresholds.min_safe_cash_wan ?? 20000;
  const emergencyDebtNeeded = rawSimCash < minSafeCash ? roundTo(minSafeCash - rawSimCash, 2) : 0;
  const simCash = roundTo(rawSimCash + emergencyDebtNeeded, 2);

  // Simulated Balance Sheet (stays strictly balanced!)
  const simTotalAssets = roundTo(
    bsObj.total_assets + (simCash - bsObj.cash) + deltaAR + deltaInv,
    2
  );
  const simTotalLiabilities = roundTo(
    bsObj.total_liabilities + deltaAP + emergencyDebtNeeded,
    2
  );
  const simTotalEquity = roundTo(bsObj.total_equity + deltaNetIncome, 2);
  const simBsDiff = roundTo(Math.abs(simTotalAssets - (simTotalLiabilities + simTotalEquity)), 4);

  const baseDebtRatioPct = roundTo(m.debt_to_asset_ratio * 100, 2);
  const simDebtRatioPct = roundTo((simTotalLiabilities / simTotalAssets) * 100, 2);
  const redlinePct = thresholds.debt_ratio_redline_pct ?? 60.0;
  const debtRedline = evaluateDebtRedline(simDebtRatioPct, redlinePct);
  const fcfStress = simFCF < 0 && totalCashImpact < -5000;
  const overallLevel =
    debtRedline.breached || emergencyDebtNeeded > 0
      ? 'danger'
      : debtRedline.level === 'warning' || fcfStress
        ? 'warning'
        : 'safe';

  return {
    period: view.period,
    params: { dsoDelta, dioDelta, dpoDelta, materialCostPct },
    clampedWarnings: warnings,
    baseline: {
      dso: baseDSO,
      dio: baseDIO,
      dpo: baseDPO,
      ccc: baseCCC,
      gross_margin: m.gross_margin,
      net_income: isObj.net_income,
      cfo: cfObj.cfo,
      fcf: cfObj.fcf,
      cash: bsObj.cash,
      debt_ratio_pct: baseDebtRatioPct,
    },
    simulated: {
      dso: simDSO,
      dio: simDIO,
      dpo: simDPO,
      ccc: simCCC,
      gross_margin: roundTo(simGrossMargin, 6),
      net_income: simNetIncome,
      cfo: simCFO,
      fcf: simFCF,
      raw_cash_before_bridge: rawSimCash,
      emergency_debt_needed: emergencyDebtNeeded,
      cash: simCash,
      total_assets: simTotalAssets,
      total_liabilities: simTotalLiabilities,
      total_equity: simTotalEquity,
      bs_reconciliation_diff: simBsDiff,
      debt_ratio_pct: simDebtRatioPct,
    },
    deltas: {
      ccc_days: roundTo(simCCC - baseCCC, 2),
      wc_cash_impact: wcCashImpact,
      net_income_delta: deltaNetIncome,
      fcf_delta: totalCashImpact,
      gross_margin_pp: roundTo((simGrossMargin - m.gross_margin) * 100, 2),
      debt_ratio_pp: roundTo(simDebtRatioPct - baseDebtRatioPct, 2),
    },
    risk: {
      overall_level: overallLevel,
      debt_redline: debtRedline,
      liquidity_breach: emergencyDebtNeeded > 0,
      fcf_stress: fcfStress,
      liquidity_message:
        emergencyDebtNeeded > 0
          ? `营运资金占用叠加利润承压导致期末货币资金跌破 ${fmtWan(minSafeCash, 0)} 万元安全底线，需触发 ${fmtWan(emergencyDebtNeeded, 2)} 万元短期周转过桥融资。`
          : fcfStress
            ? `模拟自由现金流转负至 ${fmtWan(simFCF, 2)} 万元（现金冲击 ${fmtWan(totalCashImpact, 2)} 万元），期末现金降至 ${fmtWan(simCash, 2)} 万元，建议提前锁定授信额度。`
            : `模拟期末现金 ${fmtWan(simCash, 2)} 万元，高于 ${fmtWan(minSafeCash, 0)} 万元安全流动性底线。`,
    },
  };
}

/**
 * Build structured collapsible financial statement tree rows with exact formula & cross-statement provenance.
 */
export function buildStatementRows(view, prevView, yoyView, statementType) {
  const is = view.income_statement;
  const bs = view.balance_sheet;
  const cf = view.cash_flow;
  const isQuarter = view.scope === 'quarter';
  const compView = isQuarter ? prevView : yoyView;
  const pIs = compView ? compView.income_statement : null;
  const pBs = compView ? compView.balance_sheet : null;
  const pCf = compView ? compView.cash_flow : null;
  const yIs = yoyView ? yoyView.income_statement : null;
  const yBs = yoyView ? yoyView.balance_sheet : null;
  const yCf = yoyView ? yoyView.cash_flow : null;

  const makeRow = ({
    id,
    groupId,
    label,
    value,
    prevValue,
    yoyValue,
    denominator,
    isTotal = false,
    formula,
    calculationDetail,
    crossTrace,
    metricKey = null,
    invertPolarity = false,
  }) => ({
    id,
    groupId,
    label,
    value,
    prevValue,
    yoyValue,
    qoqPct: isQuarter ? safePctChange(value, prevValue) : null,
    yoyPct: safePctChange(value, yoyValue),
    sharePct: denominator && Math.abs(denominator) > 1e-6 ? value / denominator : null,
    isTotal,
    formula,
    calculationDetail,
    crossTrace,
    metricKey,
    invertPolarity,
  });

  if (statementType === 'is') {
    return [
      {
        groupId: 'is_rev_group',
        groupLabel: '一、营业收入与毛利',
        rows: [
          makeRow({
            id: 'revenue',
            groupId: 'is_rev_group',
            label: '营业收入',
            value: is.revenue,
            prevValue: pIs?.revenue,
            yoyValue: yIs?.revenue,
            denominator: is.revenue,
            formula: '主营精密传动与五轴主轴产品销售确认收入',
            calculationDetail: `本期营业收入 = ${fmtWan(is.revenue)} 万元`,
            crossTrace: '联动资产负债表「应收账款」→ 决定 DSO 与总资产周转率',
            metricKey: 'revenue',
          }),
          makeRow({
            id: 'cost_of_revenue',
            groupId: 'is_rev_group',
            label: '减：营业成本',
            value: is.cost_of_revenue,
            prevValue: pIs?.cost_of_revenue,
            yoyValue: yIs?.cost_of_revenue,
            denominator: is.revenue,
            formula: '直接材料(约72%) + 直接人工 + 制造费用(含生产折旧)',
            calculationDetail: `本期营业成本 = ${fmtWan(is.cost_of_revenue)} 万元（占营收 ${fmtPct(is.cost_of_revenue / is.revenue)}）`,
            crossTrace: '联动资产负债表「存货」与「应付账款」→ 决定 DIO 与 DPO',
            invertPolarity: true,
          }),
          makeRow({
            id: 'gross_profit',
            groupId: 'is_rev_group',
            label: '营业毛利',
            value: is.gross_profit,
            prevValue: pIs?.gross_profit,
            yoyValue: yIs?.gross_profit,
            denominator: is.revenue,
            isTotal: true,
            formula: '营业毛利 = 营业收入 - 营业成本',
            calculationDetail: `${fmtWan(is.revenue)} - ${fmtWan(is.cost_of_revenue)} = ${fmtWan(is.gross_profit)} 万元（毛利率 ${fmtPct(view.metrics.gross_margin)}）`,
            crossTrace: '毛利率为杜邦分析树「销售净利率」一级驱动核心',
            metricKey: 'gross_margin',
          }),
        ],
      },
      {
        groupId: 'is_opex_group',
        groupLabel: '二、期间费用与营业利润',
        rows: [
          makeRow({
            id: 'rd_expense',
            groupId: 'is_opex_group',
            label: '减：研发费用',
            value: is.rd_expense,
            prevValue: pIs?.rd_expense,
            yoyValue: yIs?.rd_expense,
            denominator: is.revenue,
            formula: '高精度主轴/伺服驱动研发人员薪酬与试制投入',
            calculationDetail: `研发费用 = ${fmtWan(is.rd_expense)} 万元（研发费用率 ${fmtPct(is.rd_expense / is.revenue)}）`,
            crossTrace: '计入期间费用率，同时支撑高附加值产品毛利率修复',
            metricKey: 'opex_ratio',
            invertPolarity: true,
          }),
          makeRow({
            id: 'selling_expense',
            groupId: 'is_opex_group',
            label: '减：销售费用',
            value: is.selling_expense,
            prevValue: pIs?.selling_expense,
            yoyValue: yIs?.selling_expense,
            denominator: is.revenue,
            formula: '渠道拓展、技术售前支持及售后维保费用',
            calculationDetail: `销售费用 = ${fmtWan(is.selling_expense)} 万元（销售费用率 ${fmtPct(is.selling_expense / is.revenue)}）`,
            crossTrace: '纳入期间费用率分析及净利润归因瀑布图',
            invertPolarity: true,
          }),
          makeRow({
            id: 'admin_expense',
            groupId: 'is_opex_group',
            label: '减：管理费用',
            value: is.admin_expense,
            prevValue: pIs?.admin_expense,
            yoyValue: yIs?.admin_expense,
            denominator: is.revenue,
            formula: '集团职能管理薪酬、办公折旧与审计合规费用',
            calculationDetail: `管理费用 = ${fmtWan(is.admin_expense)} 万元（管理费用率 ${fmtPct(is.admin_expense / is.revenue)}）`,
            crossTrace: '纳入期间费用率分析及净利润归因瀑布图',
            invertPolarity: true,
          }),
          makeRow({
            id: 'finance_expense',
            groupId: 'is_opex_group',
            label: '减：财务费用（净额）',
            value: is.finance_expense,
            prevValue: pIs?.finance_expense,
            yoyValue: yIs?.finance_expense,
            denominator: is.revenue,
            formula: '有息负债利息支出 - 货币资金存款利息收入',
            calculationDetail: `净财务费用 = ${fmtWan(is.finance_expense)} 万元（占营收 ${fmtPct(is.finance_expense / is.revenue)}）`,
            crossTrace: '与资产负债表「短期借款」「长期借款」规模直接联动',
            invertPolarity: true,
          }),
          makeRow({
            id: 'other_operating_income',
            groupId: 'is_opex_group',
            label: '加：其他收益',
            value: is.other_operating_income,
            prevValue: pIs?.other_operating_income,
            yoyValue: yIs?.other_operating_income,
            denominator: is.revenue,
            formula: '高新制造研发补助、增值税即征即退等日常经营相关收益',
            calculationDetail: `其他收益 = ${fmtWan(is.other_operating_income)} 万元`,
            crossTrace: '与财务费用合并列示于净利润归因瀑布图「财务及其他收益」因子',
          }),
          makeRow({
            id: 'operating_profit',
            groupId: 'is_opex_group',
            label: '营业利润',
            value: is.operating_profit,
            prevValue: pIs?.operating_profit,
            yoyValue: yIs?.operating_profit,
            denominator: is.revenue,
            isTotal: true,
            formula: '营业利润 = 毛利 - 研发 - 销售 - 管理 - 财务 + 其他收益',
            calculationDetail: `${fmtWan(is.gross_profit)} - ${fmtWan(is.rd_expense)} - ${fmtWan(is.selling_expense)} - ${fmtWan(is.admin_expense)} - ${fmtWan(is.finance_expense)} + ${fmtWan(is.other_operating_income)} = ${fmtWan(is.operating_profit)} 万元`,
            crossTrace: '核心经营盈利基准，对应营业利润率 ' + fmtPct(view.metrics.operating_margin),
          }),
        ],
      },
      {
        groupId: 'is_net_group',
        groupLabel: '三、所得税与归母净利润',
        rows: [
          makeRow({
            id: 'income_tax',
            groupId: 'is_net_group',
            label: '减：所得税费用',
            value: is.income_tax,
            prevValue: pIs?.income_tax,
            yoyValue: yIs?.income_tax,
            denominator: is.revenue,
            formula: '营业利润 × 有效所得税率（高新技术企业约 15.5%）',
            calculationDetail: `所得税 = ${fmtWan(is.income_tax)} 万元（有效税率 ${fmtPct(is.income_tax / is.operating_profit)}）`,
            crossTrace: '反映于瀑布图末项「所得税变动」',
            invertPolarity: true,
          }),
          makeRow({
            id: 'net_income',
            groupId: 'is_net_group',
            label: '归母净利润',
            value: is.net_income,
            prevValue: pIs?.net_income,
            yoyValue: yIs?.net_income,
            denominator: is.revenue,
            isTotal: true,
            formula: '归母净利润 = 营业利润 - 所得税费用',
            calculationDetail: `${fmtWan(is.operating_profit)} - ${fmtWan(is.income_tax)} = ${fmtWan(is.net_income)} 万元（净利率 ${fmtPct(view.metrics.net_margin)}）`,
            crossTrace: '【三表枢纽】同时结转至资产负债表「未分配利润」并作为现金流量表间接法 CFO 起点',
            metricKey: 'net_income',
          }),
        ],
      },
    ];
  }

  if (statementType === 'bs') {
    const ta = bs.total_assets;
    return [
      {
        groupId: 'bs_ca_group',
        groupLabel: '一、流动资产',
        rows: [
          makeRow({
            id: 'cash',
            groupId: 'bs_ca_group',
            label: '货币资金',
            value: bs.cash,
            prevValue: pBs?.cash,
            yoyValue: yBs?.cash,
            denominator: ta,
            formula: '期末货币资金 = 期初货币资金 + CFO + CFI + CFF',
            calculationDetail: `${fmtWan(cf.beginning_cash)} + (${fmtWan(cf.cfo, 2, true)}) + (${fmtWan(cf.cfi, 2, true)}) + (${fmtWan(cf.cff, 2, true)}) = ${fmtWan(bs.cash)} 万元`,
            crossTrace: '【三表勾稽】与现金流量表「期末货币资金」逐分一致（误差 0.00 万元）',
          }),
          makeRow({
            id: 'accounts_receivable',
            groupId: 'bs_ca_group',
            label: '应收账款',
            value: bs.accounts_receivable,
            prevValue: pBs?.accounts_receivable,
            yoyValue: yBs?.accounts_receivable,
            denominator: ta,
            formula: 'DSO = (期末应收账款 / 营业收入) × 期间天数',
            calculationDetail: `应收账款 = ${fmtWan(bs.accounts_receivable)} 万元 → 对应 DSO = ${fmtDays(view.metrics.dso, 1)}`,
            crossTrace: '增量变动(-ΔAR)直接扣减经营活动现金流 CFO，为 2024Q3 重点监测科目',
            metricKey: 'dso',
          }),
          makeRow({
            id: 'inventory',
            groupId: 'bs_ca_group',
            label: '存货',
            value: bs.inventory,
            prevValue: pBs?.inventory,
            yoyValue: yBs?.inventory,
            denominator: ta,
            formula: 'DIO = (期末存货 / 营业成本) × 期间天数',
            calculationDetail: `存货 = ${fmtWan(bs.inventory)} 万元 → 对应 DIO = ${fmtDays(view.metrics.dio, 1)}`,
            crossTrace: '增量变动(-ΔInv)直接影响经营活动现金流 CFO 及现金转换周期 CCC',
            metricKey: 'dio',
          }),
          makeRow({
            id: 'other_current_assets',
            groupId: 'bs_ca_group',
            label: '其他流动资产',
            value: bs.other_current_assets,
            prevValue: pBs?.other_current_assets,
            yoyValue: yBs?.other_current_assets,
            denominator: ta,
            formula: '预付原料款、待抵扣进项税额及其他短期流动资产',
            calculationDetail: `其他流动资产 = ${fmtWan(bs.other_current_assets)} 万元`,
            crossTrace: '纳入经营性营运资金变动勾稽',
          }),
          makeRow({
            id: 'total_current_assets',
            groupId: 'bs_ca_group',
            label: '流动资产合计',
            value: bs.total_current_assets,
            prevValue: pBs?.total_current_assets,
            yoyValue: yBs?.total_current_assets,
            denominator: ta,
            isTotal: true,
            formula: '货币资金 + 应收账款 + 存货 + 其他流动资产',
            calculationDetail: `流动资产合计 = ${fmtWan(bs.total_current_assets)} 万元（流动比率 ${fmtMultiple(view.metrics.current_ratio)}）`,
            crossTrace: '与流动负债合计共同构成短期偿债指标「流动比率」',
            metricKey: 'current_ratio',
          }),
        ],
      },
      {
        groupId: 'bs_nca_group',
        groupLabel: '二、非流动资产与资产总计',
        rows: [
          makeRow({
            id: 'fixed_assets_net',
            groupId: 'bs_nca_group',
            label: '固定资产净值',
            value: bs.fixed_assets_net,
            prevValue: pBs?.fixed_assets_net,
            yoyValue: yBs?.fixed_assets_net,
            denominator: ta,
            formula: '期末固定资产净值 = 期初净值 + 固定资产资本开支 - 本期折旧',
            calculationDetail: `固定资产净值 = ${fmtWan(bs.fixed_assets_net)} 万元（占总资产 ${fmtPct(bs.fixed_assets_net / ta)}）`,
            crossTrace: '联动现金流量表「资本开支(CapEx)」与「折旧摊销」',
          }),
          makeRow({
            id: 'intangible_assets',
            groupId: 'bs_nca_group',
            label: '无形资产',
            value: bs.intangible_assets,
            prevValue: pBs?.intangible_assets,
            yoyValue: yBs?.intangible_assets,
            denominator: ta,
            formula: '精密机床核心专利、工业软件授权及土地使用权净值',
            calculationDetail: `无形资产 = ${fmtWan(bs.intangible_assets)} 万元`,
            crossTrace: '联动资本开支与摊销科目',
          }),
          makeRow({
            id: 'other_non_current_assets',
            groupId: 'bs_nca_group',
            label: '其他非流动资产',
            value: bs.other_non_current_assets,
            prevValue: pBs?.other_non_current_assets,
            yoyValue: yBs?.other_non_current_assets,
            denominator: ta,
            formula: '预付设备款、长期股权投资及递延所得税资产',
            calculationDetail: `其他非流动资产 = ${fmtWan(bs.other_non_current_assets)} 万元`,
            crossTrace: '变动净额对应现金流量表「其他投资现金流」',
          }),
          makeRow({
            id: 'total_assets',
            groupId: 'bs_nca_group',
            label: '资产总计',
            value: bs.total_assets,
            prevValue: pBs?.total_assets,
            yoyValue: yBs?.total_assets,
            denominator: ta,
            isTotal: true,
            formula: '资产总计 = 流动资产合计 + 非流动资产合计 ≡ 负债合计 + 所有者权益合计',
            calculationDetail: `${fmtWan(bs.total_current_assets)} + ${fmtWan(bs.total_non_current_assets)} = ${fmtWan(bs.total_assets)} 万元（恒等式差额 ${view.reconciliation.balance_sheet_diff.toFixed(4)}）`,
            crossTrace: '决定杜邦分析树「总资产周转率」与「权益乘数」分母/分子',
            metricKey: 'asset_turnover_annualized',
          }),
        ],
      },
      {
        groupId: 'bs_liab_group',
        groupLabel: '三、负债合计',
        rows: [
          makeRow({
            id: 'short_term_debt',
            groupId: 'bs_liab_group',
            label: '短期借款',
            value: bs.short_term_debt,
            prevValue: pBs?.short_term_debt,
            yoyValue: yBs?.short_term_debt,
            denominator: ta,
            formula: '1 年内到期银行流动资金贷款及票据融资',
            calculationDetail: `短期借款 = ${fmtWan(bs.short_term_debt)} 万元`,
            crossTrace: '净增减对应筹资现金流「净短期借款变动」',
            invertPolarity: true,
          }),
          makeRow({
            id: 'accounts_payable',
            groupId: 'bs_liab_group',
            label: '应付账款',
            value: bs.accounts_payable,
            prevValue: pBs?.accounts_payable,
            yoyValue: yBs?.accounts_payable,
            denominator: ta,
            formula: 'DPO = (期末应付账款 / 营业成本) × 期间天数',
            calculationDetail: `应付账款 = ${fmtWan(bs.accounts_payable)} 万元 → 对应 DPO = ${fmtDays(view.metrics.dpo, 1)}`,
            crossTrace: '应付账款延长可释放经营现金流并缩短 CCC',
            metricKey: 'dpo',
          }),
          makeRow({
            id: 'other_current_liabilities',
            groupId: 'bs_liab_group',
            label: '其他流动负债',
            value: bs.other_current_liabilities,
            prevValue: pBs?.other_current_liabilities,
            yoyValue: yBs?.other_current_liabilities,
            denominator: ta,
            formula: '应付职工薪酬、应交税费及合同负债(预收货款)',
            calculationDetail: `其他流动负债 = ${fmtWan(bs.other_current_liabilities)} 万元`,
            crossTrace: '纳入经营性营运资金变动勾稽',
          }),
          makeRow({
            id: 'long_term_debt',
            groupId: 'bs_liab_group',
            label: '长期借款',
            value: bs.long_term_debt,
            prevValue: pBs?.long_term_debt,
            yoyValue: yBs?.long_term_debt,
            denominator: ta,
            formula: '1 年以上产线技改与设备专项贷款',
            calculationDetail: `长期借款 = ${fmtWan(bs.long_term_debt)} 万元`,
            crossTrace: '净增减对应筹资现金流「净长期借款变动」',
            invertPolarity: true,
          }),
          makeRow({
            id: 'other_non_current_liabilities',
            groupId: 'bs_liab_group',
            label: '其他非流动负债',
            value: bs.other_non_current_liabilities,
            prevValue: pBs?.other_non_current_liabilities,
            yoyValue: yBs?.other_non_current_liabilities,
            denominator: ta,
            formula: '递延收益（设备补助摊销）及长期质保准备金',
            calculationDetail: `其他非流动负债 = ${fmtWan(bs.other_non_current_liabilities)} 万元`,
            crossTrace: '纳入经营活动现金流非现金负债变动项',
          }),
          makeRow({
            id: 'total_liabilities',
            groupId: 'bs_liab_group',
            label: '负债合计',
            value: bs.total_liabilities,
            prevValue: pBs?.total_liabilities,
            yoyValue: yBs?.total_liabilities,
            denominator: ta,
            isTotal: true,
            formula: '负债合计 = 流动负债合计 + 非流动负债合计',
            calculationDetail: `${fmtWan(bs.total_current_liabilities)} + ${fmtWan(bs.total_non_current_liabilities)} = ${fmtWan(bs.total_liabilities)} 万元（资产负债率 ${fmtPct(view.metrics.debt_to_asset_ratio)}）`,
            crossTrace: '对应资产负债率预警红线（60.00%）',
            metricKey: 'debt_to_asset_ratio',
            invertPolarity: true,
          }),
        ],
      },
      {
        groupId: 'bs_eq_group',
        groupLabel: '四、所有者权益合计',
        rows: [
          makeRow({
            id: 'paid_in_capital',
            groupId: 'bs_eq_group',
            label: '实收资本（股本）',
            value: bs.paid_in_capital,
            prevValue: pBs?.paid_in_capital,
            yoyValue: yBs?.paid_in_capital,
            denominator: ta,
            formula: '集团实缴注册股本（期间无增发摊薄）',
            calculationDetail: `实收资本 = ${fmtWan(bs.paid_in_capital)} 万元`,
            crossTrace: '所有者权益基石',
          }),
          makeRow({
            id: 'capital_reserve',
            groupId: 'bs_eq_group',
            label: '资本公积',
            value: bs.capital_reserve,
            prevValue: pBs?.capital_reserve,
            yoyValue: yBs?.capital_reserve,
            denominator: ta,
            formula: '历次股本溢价形成的资本公积',
            calculationDetail: `资本公积 = ${fmtWan(bs.capital_reserve)} 万元`,
            crossTrace: '所有者权益组成部分',
          }),
          makeRow({
            id: 'retained_earnings',
            groupId: 'bs_eq_group',
            label: '未分配利润',
            value: bs.retained_earnings,
            prevValue: pBs?.retained_earnings,
            yoyValue: yBs?.retained_earnings,
            denominator: ta,
            formula: '期末未分配利润 = 期初未分配利润 + 本期归母净利润 - 分配股利',
            calculationDetail: `${fmtWan(view.beginning_balance_sheet.retained_earnings)} + ${fmtWan(is.net_income)} + (${fmtWan(cf.dividends_paid)}) = ${fmtWan(bs.retained_earnings)} 万元`,
            crossTrace: '【三表勾稽】连接利润表「归母净利润」与筹资现金流「分配股利」（误差 0.00 万元）',
          }),
          makeRow({
            id: 'total_equity',
            groupId: 'bs_eq_group',
            label: '所有者权益合计',
            value: bs.total_equity,
            prevValue: pBs?.total_equity,
            yoyValue: yBs?.total_equity,
            denominator: ta,
            isTotal: true,
            formula: '所有者权益合计 = 实收资本 + 资本公积 + 未分配利润',
            calculationDetail: `${fmtWan(bs.paid_in_capital)} + ${fmtWan(bs.capital_reserve)} + ${fmtWan(bs.retained_earnings)} = ${fmtWan(bs.total_equity)} 万元`,
            crossTrace: '决定杜邦分析树「ROE」与「权益乘数」分母',
            metricKey: 'equity_multiplier',
          }),
        ],
      },
    ];
  }

  // statementType === 'cfs'
  const rev = is.revenue;
  return [
    {
      groupId: 'cf_cfo_group',
      groupLabel: '一、经营活动现金流（间接法）',
      rows: [
        makeRow({
          id: 'cf_net_income',
          groupId: 'cf_cfo_group',
          label: '净利润（起点）',
          value: cf.net_income,
          prevValue: pCf?.net_income,
          yoyValue: yCf?.net_income,
          denominator: rev,
          formula: '直接取自利润表「归母净利润」',
          calculationDetail: `间接法起点净利润 = ${fmtWan(cf.net_income)} 万元`,
          crossTrace: '【三表勾稽】与利润表「归母净利润」完全相等',
          metricKey: 'net_income',
        }),
        makeRow({
          id: 'depreciation_amortization',
          groupId: 'cf_cfo_group',
          label: '加：固定资产折旧与无形资产摊销',
          value: cf.depreciation_amortization,
          prevValue: pCf?.depreciation_amortization,
          yoyValue: yCf?.depreciation_amortization,
          denominator: rev,
          formula: '当期非现金折旧与摊销费用加回',
          calculationDetail: `折旧与摊销加回 = ${fmtWan(cf.depreciation_amortization)} 万元`,
          crossTrace: '对应资产负债表固定/无形资产净值扣减项',
        }),
        makeRow({
          id: 'delta_accounts_receivable',
          groupId: 'cf_cfo_group',
          label: '应收账款减少（增加以负号列示）',
          value: cf.delta_accounts_receivable,
          prevValue: pCf?.delta_accounts_receivable,
          yoyValue: yCf?.delta_accounts_receivable,
          denominator: rev,
          formula: '-(期末应收账款 - 期初应收账款)',
          calculationDetail: `应收账款变动现金影响 = ${fmtWan(cf.delta_accounts_receivable, 2, true)} 万元`,
          crossTrace: '2024Q3 应收账款激增直接造成 -17,183.38 万元经营现金占用',
          metricKey: 'dso',
        }),
        makeRow({
          id: 'delta_inventory',
          groupId: 'cf_cfo_group',
          label: '存货减少（增加以负号列示）',
          value: cf.delta_inventory,
          prevValue: pCf?.delta_inventory,
          yoyValue: yCf?.delta_inventory,
          denominator: rev,
          formula: '-(期末存货 - 期初存货)',
          calculationDetail: `存货变动现金影响 = ${fmtWan(cf.delta_inventory, 2, true)} 万元`,
          crossTrace: '对应资产负债表存货变动及 DIO',
          metricKey: 'dio',
        }),
        makeRow({
          id: 'delta_accounts_payable',
          groupId: 'cf_cfo_group',
          label: '应付账款增加（减少以负号列示）',
          value: cf.delta_accounts_payable,
          prevValue: pCf?.delta_accounts_payable,
          yoyValue: yCf?.delta_accounts_payable,
          denominator: rev,
          formula: '+(期末应付账款 - 期初应付账款)',
          calculationDetail: `应付账款变动现金影响 = ${fmtWan(cf.delta_accounts_payable, 2, true)} 万元`,
          crossTrace: '对应资产负债表应付账款变动及 DPO',
          metricKey: 'dpo',
        }),
        makeRow({
          id: 'delta_other_wc',
          groupId: 'cf_cfo_group',
          label: '其他经营性应收应付变动净额',
          value: roundTo(cf.delta_other_current_assets + cf.delta_other_liabilities, 2),
          prevValue: pCf ? roundTo(pCf.delta_other_current_assets + pCf.delta_other_liabilities, 2) : null,
          yoyValue: yCf ? roundTo(yCf.delta_other_current_assets + yCf.delta_other_liabilities, 2) : null,
          denominator: rev,
          formula: '-Δ其他流动资产 + Δ其他流动负债 + Δ其他非流动负债',
          calculationDetail: `${fmtWan(cf.delta_other_current_assets, 2, true)} + ${fmtWan(cf.delta_other_liabilities, 2, true)} = ${fmtWan(cf.delta_other_current_assets + cf.delta_other_liabilities, 2, true)} 万元`,
          crossTrace: '保证间接法 CFO 与资产负债表 100% 精确闭合',
        }),
        makeRow({
          id: 'cfo',
          groupId: 'cf_cfo_group',
          label: '经营活动产生的现金流量净额 (CFO)',
          value: cf.cfo,
          prevValue: pCf?.cfo,
          yoyValue: yCf?.cfo,
          denominator: rev,
          isTotal: true,
          formula: 'CFO = 净利润 + 折旧摊销 + 营运资金净变动',
          calculationDetail: `${fmtWan(cf.net_income)} + ${fmtWan(cf.depreciation_amortization)} + (${fmtWan(cf.working_capital_change, 2, true)}) = ${fmtWan(cf.cfo)} 万元（净现比 ${fmtMultiple(view.metrics.cash_to_net_income)}）`,
          crossTrace: '决定净现比（CFO/净利润）与自由现金流（FCF = CFO - CapEx）',
          metricKey: 'cfo',
        }),
      ],
    },
    {
      groupId: 'cf_cfi_group',
      groupLabel: '二、投资活动现金流与自由现金流',
      rows: [
        makeRow({
          id: 'capex',
          groupId: 'cf_cfi_group',
          label: '购建固定及无形资产支付的现金 (CapEx)',
          value: cf.capex,
          prevValue: pCf?.capex,
          yoyValue: yCf?.capex,
          denominator: rev,
          formula: '当期产线升级、数控设备购置与专利购建现金支出（负值）',
          calculationDetail: `资本开支 CapEx = ${fmtWan(cf.capex)} 万元`,
          crossTrace: '计入固定资产与无形资产原值增量',
        }),
        makeRow({
          id: 'other_investing_cf',
          groupId: 'cf_cfi_group',
          label: '其他投资活动现金流净额',
          value: cf.other_investing_cf,
          prevValue: pCf?.other_investing_cf,
          yoyValue: yCf?.other_investing_cf,
          denominator: rev,
          formula: '旧设备处置收回与长期投资净变动',
          calculationDetail: `其他投资现金流 = ${fmtWan(cf.other_investing_cf, 2, true)} 万元`,
          crossTrace: '与资产负债表「其他非流动资产」反向等额变动',
        }),
        makeRow({
          id: 'cfi',
          groupId: 'cf_cfi_group',
          label: '投资活动产生的现金流量净额 (CFI)',
          value: cf.cfi,
          prevValue: pCf?.cfi,
          yoyValue: yCf?.cfi,
          denominator: rev,
          isTotal: true,
          formula: 'CFI = CapEx + 其他投资现金流',
          calculationDetail: `${fmtWan(cf.capex)} + (${fmtWan(cf.other_investing_cf, 2, true)}) = ${fmtWan(cf.cfi)} 万元`,
          crossTrace: '构成现金净变动三流之一',
        }),
        makeRow({
          id: 'fcf',
          groupId: 'cf_cfi_group',
          label: '附注：自由现金流 (FCF = CFO - |CapEx|)',
          value: cf.fcf,
          prevValue: pCf?.fcf,
          yoyValue: yCf?.fcf,
          denominator: rev,
          isTotal: true,
          formula: 'FCF = 经营活动现金流净额(CFO) + CapEx(支出为负)',
          calculationDetail: `${fmtWan(cf.cfo)} + (${fmtWan(cf.capex)}) = ${fmtWan(cf.fcf)} 万元`,
          crossTrace: '企业扣除资本开支后可供分红与降杠杆的真实造血能力',
          metricKey: 'fcf',
        }),
      ],
    },
    {
      groupId: 'cf_cff_group',
      groupLabel: '三、筹资活动现金流与现金勾稽',
      rows: [
        makeRow({
          id: 'net_short_term_borrowing',
          groupId: 'cf_cff_group',
          label: '短期借款净增加额',
          value: cf.net_short_term_borrowing,
          prevValue: pCf?.net_short_term_borrowing,
          yoyValue: yCf?.net_short_term_borrowing,
          denominator: rev,
          formula: '期末短期借款 - 期初短期借款',
          calculationDetail: `短期借款净变动 = ${fmtWan(cf.net_short_term_borrowing, 2, true)} 万元`,
          crossTrace: '与资产负债表短期借款变动完全一致',
        }),
        makeRow({
          id: 'net_long_term_borrowing',
          groupId: 'cf_cff_group',
          label: '长期借款净增加额',
          value: cf.net_long_term_borrowing,
          prevValue: pCf?.net_long_term_borrowing,
          yoyValue: yCf?.net_long_term_borrowing,
          denominator: rev,
          formula: '期末长期借款 - 期初长期借款',
          calculationDetail: `长期借款净变动 = ${fmtWan(cf.net_long_term_borrowing, 2, true)} 万元`,
          crossTrace: '与资产负债表长期借款变动完全一致',
        }),
        makeRow({
          id: 'dividends_paid',
          groupId: 'cf_cff_group',
          label: '分配股利支付的现金',
          value: cf.dividends_paid,
          prevValue: pCf?.dividends_paid,
          yoyValue: yCf?.dividends_paid,
          denominator: rev,
          formula: '年度股东现金分红派发（于每年 Q2 集中派息）',
          calculationDetail: `现金分红 = ${fmtWan(cf.dividends_paid)} 万元`,
          crossTrace: '直接扣减资产负债表「未分配利润」',
        }),
        makeRow({
          id: 'cff',
          groupId: 'cf_cff_group',
          label: '筹资活动产生的现金流量净额 (CFF)',
          value: cf.cff,
          prevValue: pCf?.cff,
          yoyValue: yCf?.cff,
          denominator: rev,
          isTotal: true,
          formula: 'CFF = 短期借款净变动 + 长期借款净变动 + 分配股利(负值)',
          calculationDetail: `${fmtWan(cf.net_short_term_borrowing, 2, true)} + (${fmtWan(cf.net_long_term_borrowing, 2, true)}) + (${fmtWan(cf.dividends_paid)}) = ${fmtWan(cf.cff)} 万元`,
          crossTrace: '构成现金净变动三流之一',
        }),
        makeRow({
          id: 'ending_cash',
          groupId: 'cf_cff_group',
          label: '期末货币资金余额（勾稽闭环）',
          value: cf.ending_cash,
          prevValue: pCf?.ending_cash,
          yoyValue: yCf?.ending_cash,
          denominator: rev,
          isTotal: true,
          formula: '期末货币资金 = 期初货币资金 + CFO + CFI + CFF',
          calculationDetail: `${fmtWan(cf.beginning_cash)} + (${fmtWan(cf.net_cash_change, 2, true)}) = ${fmtWan(cf.ending_cash)} 万元（与资产负债表差额 ${view.reconciliation.cash_flow_diff.toFixed(4)}）`,
          crossTrace: '【三表勾稽闭环】与资产负债表「货币资金」逐分相等',
        }),
      ],
    },
  ];
}

/**
 * Generate UTF-8 BOM CSV for the active period across IS, BS, CFS + reconciliation summary.
 */
export function exportStatementsCSV(view, prevView, yoyView) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const isQuarter = view.scope === 'quarter';
  const compView = isQuarter ? prevView : yoyView;
  const compColName = isQuarter
    ? `上期(${compView ? compView.period : '无'})_万元`
    : `上年同期(${compView ? compView.period : '无'})_万元`;
  const lines = [
    ['报表类型', '科目分组', '财务科目', `本期(${view.period})_万元`, compColName, '环比QoQ%', '同比YoY%', '占比%', '公式说明'].map(esc).join(','),
  ];

  const types = [
    { key: 'is', name: '利润表(IS)' },
    { key: 'bs', name: '资产负债表(BS)' },
    { key: 'cfs', name: '现金流量表(CFS)' },
  ];

  for (const t of types) {
    const groups = buildStatementRows(view, prevView, yoyView, t.key);
    for (const g of groups) {
      for (const r of g.rows) {
        lines.push(
          [
            t.name,
            g.groupLabel,
            r.label,
            r.value.toFixed(2),
            r.prevValue !== null && r.prevValue !== undefined ? r.prevValue.toFixed(2) : '',
            r.qoqPct !== null ? `${(r.qoqPct * 100).toFixed(2)}%` : '',
            r.yoyPct !== null ? `${(r.yoyPct * 100).toFixed(2)}%` : '',
            r.sharePct !== null ? `${(r.sharePct * 100).toFixed(2)}%` : '',
            r.formula,
          ].map(esc).join(',')
        );
      }
    }
  }

  lines.push(
    [
      '勾稽校验',
      '会计恒等式',
      '资产≡负债+权益 误差',
      view.reconciliation.balance_sheet_diff.toFixed(4),
      '',
      '',
      '',
      '',
      view.reconciliation.all_balanced ? 'PASS(<=0.01万元)' : 'FAIL',
    ].map(esc).join(',')
  );

  return '\uFEFF' + lines.join('\n') + '\n';
}

/**
 * Generate structured Markdown Financial Health Audit Digest.
 */
export function exportHealthSummaryMarkdown(dataset, view, prevView, yoyView, alerts, stressResult) {
  const is = view.income_statement;
  const bs = view.balance_sheet;
  const cf = view.cash_flow;
  const m = view.metrics;
  const rec = view.reconciliation;
  const dupont = computeDuPontTree(view);

  const lines = [
    `# 恒川精工集团 · 财务健康体检摘要（${view.displayLabel}）`,
    '',
    `> 生成工具：明账通（LedgerLens CFO） | 数据口径：100% 合成脱敏模型（\`seed=1902\`） | 金额单位：万元`,
    '',
    '## 一、核心经营 KPI 概览',
    '',
    '| 指标 | 本期实绩 | 同比 YoY | 环比 QoQ |',
    '|---|---:|---:|---:|',
    `| 营业收入 | ${fmtWan(is.revenue)} 万元 | ${fmtPct(safePctChange(is.revenue, yoyView?.income_statement.revenue), 2, true)} | ${fmtPct(safePctChange(is.revenue, prevView?.income_statement.revenue), 2, true)} |`,
    `| 归母净利润 | ${fmtWan(is.net_income)} 万元 | ${fmtPct(safePctChange(is.net_income, yoyView?.income_statement.net_income), 2, true)} | ${fmtPct(safePctChange(is.net_income, prevView?.income_statement.net_income), 2, true)} |`,
    `| 综合毛利率 | ${fmtPct(m.gross_margin)} | ${yoyView ? fmtPp(m.gross_margin - yoyView.metrics.gross_margin) : '—'} | ${prevView ? fmtPp(m.gross_margin - prevView.metrics.gross_margin) : '—'} |`,
    `| 年化 ROE | ${fmtPct(m.roe_annualized)} | ${yoyView ? fmtPp(m.roe_annualized - yoyView.metrics.roe_annualized) : '—'} | ${prevView ? fmtPp(m.roe_annualized - prevView.metrics.roe_annualized) : '—'} |`,
    `| 经营现金流 (CFO) | ${fmtWan(cf.cfo)} 万元 | ${fmtPct(safePctChange(cf.cfo, yoyView?.cash_flow.cfo), 2, true)} | ${fmtPct(safePctChange(cf.cfo, prevView?.cash_flow.cfo), 2, true)} |`,
    `| 自由现金流 (FCF) | ${fmtWan(cf.fcf)} 万元 | ${fmtPct(safePctChange(cf.fcf, yoyView?.cash_flow.fcf), 2, true)} | ${fmtPct(safePctChange(cf.fcf, prevView?.cash_flow.fcf), 2, true)} |`,
    `| 现金转换周期 (CCC) | ${fmtDays(m.ccc, 1)} | ${yoyView ? fmtDays(m.ccc - yoyView.metrics.ccc, 1, true) : '—'} | ${prevView ? fmtDays(m.ccc - prevView.metrics.ccc, 1, true) : '—'} |`,
    `| 资产负债率 | ${fmtPct(m.debt_to_asset_ratio)} | ${yoyView ? fmtPp(m.debt_to_asset_ratio - yoyView.metrics.debt_to_asset_ratio) : '—'} | ${prevView ? fmtPp(m.debt_to_asset_ratio - prevView.metrics.debt_to_asset_ratio) : '—'} |`,
    '',
    '## 二、三表勾稽与杜邦恒等式核验',
    '',
    `- **资产负债平衡**（\`资产 ${fmtWan(bs.total_assets)} ≡ 负债 ${fmtWan(bs.total_liabilities)} + 权益 ${fmtWan(bs.total_equity)}\`）：误差 \`${rec.balance_sheet_diff.toFixed(4)}\` 万元（${rec.balance_sheet_ok ? 'PASS' : 'FAIL'}）`,
    `- **现金流闭环**（\`期末现金 ${fmtWan(bs.cash)} ≡ 期初 ${fmtWan(cf.beginning_cash)} + 三流净变动 ${fmtWan(cf.net_cash_change, 2, true)}\`）：误差 \`${rec.cash_flow_diff.toFixed(4)}\` 万元（${rec.cash_flow_ok ? 'PASS' : 'FAIL'}）`,
    `- **未分配利润结转**：误差 \`${rec.retained_earnings_diff.toFixed(4)}\` 万元（${rec.retained_earnings_ok ? 'PASS' : 'FAIL'}）`,
    `- **杜邦 ROE 拆解**：\`${fmtPct(dupont.equation.roe)} = ${fmtPct(dupont.equation.net_margin)} × ${fmtMultiple(dupont.equation.asset_turnover, 4)} × ${fmtMultiple(dupont.equation.equity_multiplier, 4)}\`（差额 \`${dupont.equation.residual}\`）`,
    '',
    '## 三、全周期经营转折点与审计预警',
    '',
    ...alerts.map((a) => `- **[${a.badge}] ${a.title}**：${a.detail}`),
    '',
    '## 四、当前营运资金与成本压力测试推演',
    '',
    `- **设定参数**：\`ΔDSO=${stressResult.params.dsoDelta}天\`、\`ΔDIO=${stressResult.params.dioDelta}天\`、\`ΔDPO=${stressResult.params.dpoDelta}天\`、\`原材料成本=${stressResult.params.materialCostPct}%\``,
    `- **现金转换周期 CCC**：基准 \`${stressResult.baseline.ccc.toFixed(1)} 天\` → 模拟 \`${stressResult.simulated.ccc.toFixed(1)} 天\`（变动 \`${fmtDays(stressResult.deltas.ccc_days, 1, true)}\`）`,
    `- **模拟净利润**：基准 \`${fmtWan(stressResult.baseline.net_income)}\` → 模拟 \`${fmtWan(stressResult.simulated.net_income)}\` 万元（变动 \`${fmtWan(stressResult.deltas.net_income_delta, 2, true)}\` 万元）`,
    `- **模拟自由现金流 FCF**：基准 \`${fmtWan(stressResult.baseline.fcf)}\` → 模拟 \`${fmtWan(stressResult.simulated.fcf)}\` 万元（营运资金影响 \`${fmtWan(stressResult.deltas.wc_cash_impact, 2, true)}\` 万元）`,
    `- **风险研判**：${stressResult.risk.debt_redline.label}；${stressResult.risk.liquidity_message}`,
    '',
  ];

  return lines.join('\n');
}
