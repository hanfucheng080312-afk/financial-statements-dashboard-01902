#!/usr/bin/env node
/**
 * 明账通 (LedgerLens CFO) — 零依赖 Node.js 自动化核验脚本
 * Scenario: #01902 (Task #10891)
 *
 * Flags:
 *   --check-structure    验证四部分仓库结构、必需文件齐全非空与数据同步
 *   --check-rubric       验证 32 条二元 Rubric 分布、字段规范与 REQ-01..18 全覆盖
 *   --check-math         对纯函数财务引擎与原生 SVG 渲染执行全面定量断言
 *   --check-compliance   全仓扫描零外部 HTTP/CDN、零 PII/凭据及 AI 训练/改写授权声明
 *   --check-uniqueness   输出 04_rubric/scenario_fingerprint.json 查重指纹清单
 *   (no flags = run all checks)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  buildPeriodView,
  getComparativeViews,
  verifyAllReconciliations,
  computeWaterfall,
  computeDuPontTree,
  getMetricHistory,
  detectTurningPoints,
  evaluateDebtRedline,
  runStressTest,
  buildStatementRows,
  exportStatementsCSV,
  exportHealthSummaryMarkdown,
} from '../03_reference_solution/src/accounting_engine.js';

import {
  renderSparklineSVG,
  renderWaterfallSVG,
  renderDuPontTreeSVG,
  renderMetricTrendSVG,
  renderCashFlowDualAxisSVG,
  renderStressCompareSVG,
} from '../03_reference_solution/src/finance_svg.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function walkFiles(dir, ignoreDirs = new Set(['.git', 'node_modules', '__pycache__'])) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, ignoreDirs));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

const assertions = [];
function assertCheck(section, id, condition, detail) {
  assertions.push({ section, id, passed: Boolean(condition), detail });
  if (!condition) {
    console.error(`[FAIL] [${section}] ${id}: ${detail}`);
  } else {
    console.log(`[PASS] [${section}] ${id}: ${detail}`);
  }
}

function checkStructure() {
  const requiredFiles = [
    'README.md',
    'LICENSE_AND_PROVENANCE.md',
    '01_prompt/requirements.md',
    '02_inputs/generate_financial_model.py',
    '02_inputs/statements_12q.json',
    '02_inputs/statements_summary.csv',
    '02_inputs/accounting_rules.json',
    '02_inputs/layout_wireframe.svg',
    '02_inputs/checksums.json',
    '03_reference_solution/index.html',
    '03_reference_solution/styles/cfo.css',
    '03_reference_solution/src/accounting_engine.js',
    '03_reference_solution/src/finance_svg.js',
    '03_reference_solution/src/app.js',
    '03_reference_solution/data/statements_12q.json',
    '03_reference_solution/data/accounting_rules.json',
    '03_reference_solution/BUILD_AND_RUN.md',
    '04_rubric/rubric.json',
    '04_rubric/rubric.md',
    '04_rubric/verify_solution.mjs',
  ];

  const missing = [];
  const empty = [];
  for (const rel of requiredFiles) {
    const abs = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(abs)) {
      missing.push(rel);
    } else if (fs.statSync(abs).size === 0) {
      empty.push(rel);
    }
  }

  assertCheck(
    'structure',
    'required_files_exist',
    missing.length === 0 && empty.length === 0,
    `checked=${requiredFiles.length}, missing=[${missing.join(',')}], empty=[${empty.join(',')}]`
  );

  // Verify 02_inputs <-> 03_reference_solution/data byte-exact sync
  const syncPairs = [
    ['02_inputs/statements_12q.json', '03_reference_solution/data/statements_12q.json'],
    ['02_inputs/accounting_rules.json', '03_reference_solution/data/accounting_rules.json'],
  ];
  for (const [a, b] of syncPairs) {
    const shaA = sha256File(path.join(REPO_ROOT, a));
    const shaB = sha256File(path.join(REPO_ROOT, b));
    assertCheck('structure', `sync_${path.basename(a)}`, shaA === shaB, `${a} sha256 === ${b} sha256 (${shaA.slice(0, 12)})`);
  }

  // Verify CSS has key tokens, tabular-nums, responsive breakpoints, print & focus-visible
  const css = fs.readFileSync(path.join(REPO_ROOT, '03_reference_solution/styles/cfo.css'), 'utf8');
  assertCheck(
    'structure',
    'css_tokens_present',
    css.includes('--bg-page') && css.includes('--ink-brand') && css.includes('--good: #0A785B') && css.includes('--bad: #C83E3B'),
    'cfo.css declares institutional WCAG-AA palette tokens'
  );
  assertCheck('structure', 'css_tabular_nums', css.includes('tabular-nums'), 'cfo.css declares font-variant-numeric: tabular-nums');
  assertCheck(
    'structure',
    'css_responsive_breakpoints',
    css.includes('max-width: 1279px') && css.includes('max-width: 767px') && css.includes('minmax(0, 1fr)'),
    'cfo.css declares tablet/mobile breakpoints with zero-overflow minmax(0, 1fr)'
  );
  assertCheck('structure', 'css_a11y_and_print', css.includes(':focus-visible') && css.includes('@media print'), 'cfo.css declares :focus-visible and @media print');

  // Verify app.js escapes user search query against HTML injection and implements tablist arrow navigation
  const appJs = fs.readFileSync(path.join(REPO_ROOT, '03_reference_solution/src/app.js'), 'utf8');
  assertCheck(
    'structure',
    'app_xss_and_keyboard_a11y',
    appJs.includes('function escHtml(') && appJs.includes('escHtml(state.searchQuery.trim())') && appJs.includes('wireTablistKeyboard'),
    'app.js escapes search empty-state text and wires WAI-ARIA arrow-key tablist navigation'
  );
}

const KNOWN_CHECK_IDS = new Set([
  'required_files_exist',
  'sync_statements_12q.json',
  'sync_accounting_rules.json',
  'css_tokens_present',
  'css_tabular_nums',
  'css_responsive_breakpoints',
  'css_a11y_and_print',
  'app_xss_and_keyboard_a11y',
  'balance_sheet_identity_12q_3y',
  'cash_flow_identity_12q_3y',
  'retained_earnings_identity_12q_3y',
  'dupont_roe_identity_12q_3y',
  'ytd_scope_reconciliation',
  'ytd_comparative_rigor',
  'waterfall_sum_closure_all_pairs',
  'turning_point_2024Q3_ar_slowdown',
  'turning_point_2025Q1_gm_recovery',
  'stress_ccc_and_balance',
  'stress_real_60pct_redline_breach',
  'stress_input_clamping',
  'debt_redline_60pct_logic',
  'svg_render_sparkline',
  'svg_render_waterfall',
  'svg_render_dupont',
  'svg_render_trend',
  'svg_render_cashflow',
  'svg_render_stress',
  'svg_cjk_font_declared',
  'statement_rows_provenance',
  'export_csv_valid',
  'export_markdown_valid',
  'zero_external_http_cdn_in_code',
  'zero_pii_and_secrets',
  'license_mit_and_ai_training_clause',
  'scenario_fingerprint_written',
]);

function checkRubric() {
  const rubricPath = path.join(REPO_ROOT, '04_rubric/rubric.json');
  const rubric = JSON.parse(fs.readFileSync(rubricPath, 'utf8'));
  const items = rubric.items || [];

  const counts = { visual: 0, functional: 0, quantitative: 0 };
  const validDims = new Set(['visual', 'functional', 'quantitative']);
  const reqCovered = new Set();
  const unknownCheckIds = [];
  let allBinary = true;

  for (const it of items) {
    if (validDims.has(it.dimension)) counts[it.dimension] += 1;
    const crit = String(it.yes_no_criterion || '');
    if (!crit.includes('是/否') || !it.operation_path || !it.expected_threshold) {
      allBinary = false;
    }
    if (it.automated_check_id && !KNOWN_CHECK_IDS.has(it.automated_check_id)) {
      unknownCheckIds.push(`${it.id}:${it.automated_check_id}`);
    }
    for (const r of it.req_refs || []) reqCovered.add(r);
  }

  assertCheck('rubric', 'total_count_32', items.length === 32, `total=${items.length} (expected 32)`);
  assertCheck(
    'rubric',
    'dimension_distribution',
    counts.visual === 10 && counts.functional === 12 && counts.quantitative === 10,
    `visual=${counts.visual}, functional=${counts.functional}, quantitative=${counts.quantitative}`
  );
  assertCheck('rubric', 'all_binary_yes_no', allBinary, 'all 32 items have explicit yes/no criterion, operation_path & expected_threshold');
  assertCheck('rubric', 'automated_check_ids_aligned', unknownCheckIds.length === 0, `unmatched=[${unknownCheckIds.join(',')}]`);

  const missingReqs = [];
  for (let i = 1; i <= 18; i += 1) {
    const key = `REQ-${String(i).padStart(2, '0')}`;
    if (!reqCovered.has(key)) missingReqs.push(key);
  }
  assertCheck('rubric', 'covers_req_01_to_18', missingReqs.length === 0, `covered=${reqCovered.size}/18, missing=[${missingReqs.join(',')}]`);
}

function checkMath() {
  const dataset = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '02_inputs/statements_12q.json'), 'utf8'));
  const rules = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '02_inputs/accounting_rules.json'), 'utf8'));

  // 1. All 12 quarters + 3 annuals reconciliations
  const rec = verifyAllReconciliations(dataset, rules);
  assertCheck(
    'math',
    'balance_sheet_identity_12q_3y',
    rec.quarters_checked === 12 && rec.annuals_checked === 3 && rec.max_bs_diff <= 0.01,
    `checked=${rec.quarters_checked}Q+${rec.annuals_checked}Y, max_bs_diff=${rec.max_bs_diff} <= 0.01`
  );
  assertCheck(
    'math',
    'cash_flow_identity_12q_3y',
    rec.max_cf_diff <= 0.01,
    `max_cf_diff=${rec.max_cf_diff} <= 0.01`
  );
  assertCheck(
    'math',
    'retained_earnings_identity_12q_3y',
    rec.max_re_diff <= 0.01,
    `max_re_diff=${rec.max_re_diff} <= 0.01`
  );
  assertCheck(
    'math',
    'dupont_roe_identity_12q_3y',
    rec.max_dupont_diff <= 0.0001,
    `max_dupont_diff=${rec.max_dupont_diff} <= 0.0001`
  );

  // 2. YTD scope reconciliation & non-distorted YoY-only comparative check
  const ytd2025q3 = buildPeriodView(dataset, 'ytd', '2025Q3');
  assertCheck(
    'math',
    'ytd_scope_reconciliation',
    ytd2025q3.reconciliation.all_balanced && ytd2025q3.days === 270,
    `2025Q3 YTD days=${ytd2025q3.days}, bs_diff=${ytd2025q3.reconciliation.balance_sheet_diff}, cf_diff=${ytd2025q3.reconciliation.cash_flow_diff}`
  );
  const ytd2024q1Comp = getComparativeViews(dataset, 'ytd', '2024Q1');
  const ann2025Comp = getComparativeViews(dataset, 'annual', 'FY2025');
  assertCheck(
    'math',
    'ytd_comparative_rigor',
    ytd2024q1Comp.prev === null &&
      ytd2024q1Comp.yoy?.period === '2023Q1' &&
      ytd2024q1Comp.yoy?.days === 90 &&
      ann2025Comp.prev === null &&
      ann2025Comp.yoy?.period === 'FY2024',
    `YTD 2024Q1 prev=null, yoy=2023Q1(90d); FY2025 prev=null, yoy=FY2024`
  );

  // 3. Waterfall factor sum closure across all comparable YoY & QoQ pairs
  let wfChecked = 0;
  let wfMaxResidual = 0;
  for (const q of dataset.quarters) {
    const { current, prev, yoy } = getComparativeViews(dataset, 'quarter', q.period);
    for (const base of [prev, yoy]) {
      if (!base) continue;
      const wf = computeWaterfall(current, base);
      wfChecked += 1;
      wfMaxResidual = Math.max(wfMaxResidual, wf.residual);
    }
  }
  for (const a of dataset.annuals) {
    const { current, yoy } = getComparativeViews(dataset, 'annual', a.period);
    if (yoy) {
      const wf = computeWaterfall(current, yoy);
      wfChecked += 1;
      wfMaxResidual = Math.max(wfMaxResidual, wf.residual);
    }
  }
  assertCheck(
    'math',
    'waterfall_sum_closure_all_pairs',
    wfChecked >= 21 && wfMaxResidual <= 0.01,
    `pairs_checked=${wfChecked}, max_residual=${wfMaxResidual} <= 0.01`
  );

  // 4. Planted turning point detection: 2024Q3 AR slowdown & 2025Q1 GM recovery
  const alerts = detectTurningPoints(dataset, rules);
  const ar2024q3 = alerts.find((a) => a.period === '2024Q3' && a.type === 'ar_turnover_slowdown');
  const gm2025q1 = alerts.find((a) => a.period === '2025Q1' && a.type === 'gross_margin_recovery');
  assertCheck('math', 'turning_point_2024Q3_ar_slowdown', Boolean(ar2024q3), ar2024q3 ? ar2024q3.title : 'NOT FOUND');
  assertCheck('math', 'turning_point_2025Q1_gm_recovery', Boolean(gm2025q1), gm2025q1 ? gm2025q1.title : 'NOT FOUND');

  // 5. Stress test CCC, adverse cost/working-capital, liquidity bridge, genuine 60% debt redline breach & clamping
  const v2024q3 = buildPeriodView(dataset, 'quarter', '2024Q3');
  const vFY2024 = buildPeriodView(dataset, 'annual', 'FY2024');
  const stressAdverse = runStressTest(v2024q3, { dsoDelta: 35, dioDelta: 35, dpoDelta: -20, materialCostPct: 10 }, rules);
  const stressFY24Max = runStressTest(vFY2024, { dsoDelta: 35, dioDelta: 35, dpoDelta: -20, materialCostPct: 10 }, rules);
  const expectedCCC = Number((stressAdverse.simulated.dso + stressAdverse.simulated.dio - stressAdverse.simulated.dpo).toFixed(2));
  assertCheck(
    'math',
    'stress_ccc_and_balance',
    Math.abs(stressAdverse.simulated.ccc - expectedCCC) <= 0.02 &&
      stressAdverse.simulated.bs_reconciliation_diff <= 0.01 &&
      stressAdverse.deltas.net_income_delta < 0 &&
      stressAdverse.risk.liquidity_breach === true,
    `simCCC=${stressAdverse.simulated.ccc}, deltaNI=${stressAdverse.deltas.net_income_delta}, emergencyDebt=${stressAdverse.simulated.emergency_debt_needed}, bsDiff=${stressAdverse.simulated.bs_reconciliation_diff}`
  );
  assertCheck(
    'math',
    'stress_real_60pct_redline_breach',
    stressAdverse.risk.debt_redline.breached === true &&
      stressAdverse.simulated.debt_ratio_pct >= 60.0 &&
      stressFY24Max.risk.debt_redline.breached === true &&
      stressFY24Max.simulated.debt_ratio_pct >= 60.0 &&
      stressFY24Max.simulated.bs_reconciliation_diff <= 0.01,
    `2024Q3 maxDR=${stressAdverse.simulated.debt_ratio_pct}% (breached=${stressAdverse.risk.debt_redline.breached}), FY2024 maxDR=${stressFY24Max.simulated.debt_ratio_pct}% (breached=${stressFY24Max.risk.debt_redline.breached})`
  );

  // Clamping test for NaN and out-of-range inputs
  const stressClamped = runStressTest(v2024q3, { dsoDelta: 'abc', dioDelta: 999, dpoDelta: -999, materialCostPct: Infinity }, rules);
  assertCheck(
    'math',
    'stress_input_clamping',
    stressClamped.clampedWarnings.length === 4 &&
      stressClamped.params.dsoDelta === 0 &&
      stressClamped.params.dioDelta === 35 &&
      stressClamped.params.dpoDelta === -20 &&
      stressClamped.params.materialCostPct === 0 &&
      Number.isFinite(stressClamped.simulated.fcf),
    `warnings=${stressClamped.clampedWarnings.length}, params=${JSON.stringify(stressClamped.params)}`
  );

  // Debt redline boundary assertion (60% redline)
  const redlineSafe = evaluateDebtRedline(47.93, 60.0);
  const redlineBreach = evaluateDebtRedline(61.45, 60.0);
  assertCheck(
    'math',
    'debt_redline_60pct_logic',
    redlineSafe.breached === false && redlineBreach.breached === true && redlineBreach.level === 'danger',
    `47.93%->breached=${redlineSafe.breached}, 61.45%->breached=${redlineBreach.breached}`
  );

  // 6. Native SVG generation integrity (valid <svg>, zero NaN/undefined)
  const { current, prev, yoy } = getComparativeViews(dataset, 'quarter', '2025Q4');
  const dupont = computeDuPontTree(current);
  const hist = getMetricHistory(dataset, 'roe_annualized');
  const wf = computeWaterfall(current, yoy);
  const svgs = {
    sparkline: renderSparklineSVG(hist.series, '2025Q4'),
    waterfall: renderWaterfallSVG(wf),
    dupont: renderDuPontTreeSVG(dupont, 'roe_annualized'),
    trend: renderMetricTrendSVG(hist, '2025Q4'),
    cashflow: renderCashFlowDualAxisSVG(dataset.quarters, '2025Q4'),
    stress: renderStressCompareSVG(stressAdverse),
  };
  for (const [name, markup] of Object.entries(svgs)) {
    const ok = markup.startsWith('<svg') && markup.includes('</svg>') && !markup.includes('NaN') && !markup.includes('undefined');
    assertCheck('math', `svg_render_${name}`, ok, `len=${markup.length}, noNaN=${!markup.includes('NaN')}`);
  }
  const allHaveCjkFont = Object.values(svgs).every((m) => m.includes('Noto Sans CJK SC') && m.includes('PingFang SC'));
  assertCheck('math', 'svg_cjk_font_declared', allHaveCjkFont, 'all 6 SVG builders embed CJK font-family fallback stack');

  // 7. Statement rows provenance + CSV & Markdown exports
  const isGroups = buildStatementRows(current, prev, yoy, 'is');
  const bsGroups = buildStatementRows(current, prev, yoy, 'bs');
  const cfsGroups = buildStatementRows(current, prev, yoy, 'cfs');
  const allRows = [...isGroups, ...bsGroups, ...cfsGroups].flatMap((g) => g.rows);
  const allHaveFormula = allRows.every((r) => r.formula && r.calculationDetail && r.crossTrace);
  assertCheck('math', 'statement_rows_provenance', allRows.length >= 35 && allHaveFormula, `rows=${allRows.length}, allHaveFormula=${allHaveFormula}`);

  const csv = exportStatementsCSV(current, prev, yoy);
  assertCheck('math', 'export_csv_valid', csv.startsWith('\uFEFF') && csv.includes('利润表(IS)') && csv.includes('资产负债表(BS)') && csv.includes('现金流量表(CFS)') && csv.includes('PASS'), `csv_bytes=${Buffer.byteLength(csv, 'utf8')}`);

  const md = exportHealthSummaryMarkdown(dataset, current, prev, yoy, alerts, stressAdverse);
  assertCheck('math', 'export_markdown_valid', md.includes('恒川精工集团') && md.includes('杜邦 ROE 拆解') && md.includes('2024Q3') && md.includes('2025Q1'), `md_bytes=${Buffer.byteLength(md, 'utf8')}`);
}

function checkCompliance() {
  // Scan all code files in 03_reference_solution and 02_inputs/generate_financial_model.py for external URLs
  const codeFiles = [
    ...walkFiles(path.join(REPO_ROOT, '03_reference_solution')).filter((f) => /\.(html|css|js|mjs)$/i.test(f)),
    path.join(REPO_ROOT, '02_inputs/generate_financial_model.py'),
  ];
  const urlRe = /https?:\/\/[^\s"'`<>]+/gi;
  const externalUrls = [];
  for (const f of codeFiles) {
    const text = fs.readFileSync(f, 'utf8');
    const matches = text.match(urlRe) || [];
    for (const m of matches) {
      if (
        !m.startsWith('http://127.0.0.1') &&
        !m.startsWith('http://localhost') &&
        m !== 'http://www.w3.org/2000/svg'
      ) {
        externalUrls.push(`${path.relative(REPO_ROOT, f)}: ${m}`);
      }
    }
  }
  assertCheck(
    'compliance',
    'zero_external_http_cdn_in_code',
    externalUrls.length === 0,
    `scanned_code_files=${codeFiles.length}, external_urls=[${externalUrls.join('; ')}]`
  );

  // Scan entire repo for real PII / secrets / API keys
  const allFiles = walkFiles(REPO_ROOT).filter((f) => !f.endsWith('verify_solution.mjs') && !f.endsWith('scenario_fingerprint.json'));
  const secretPatterns = [
    { name: 'clawhunt_key', re: /\bcph_[0-9a-f]{32,}\b/i },
    { name: 'openai_key', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
    { name: 'github_pat', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
    { name: 'cn_id_card', re: /\b[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/ },
    { name: 'cn_mobile', re: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
    { name: 'email_addr', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  ];
  const piiHits = [];
  for (const f of allFiles) {
    const text = fs.readFileSync(f, 'utf8');
    for (const sp of secretPatterns) {
      const m = text.match(sp.re);
      if (m) {
        piiHits.push(`${path.relative(REPO_ROOT, f)}[${sp.name}]=${m[0]}`);
      }
    }
  }
  assertCheck('compliance', 'zero_pii_and_secrets', piiHits.length === 0, `scanned_files=${allFiles.length}, hits=[${piiHits.join('; ')}]`);

  // License & AI training/adaptation authorization check
  const lic = fs.readFileSync(path.join(REPO_ROOT, 'LICENSE_AND_PROVENANCE.md'), 'utf8');
  const hasMit = lic.includes('MIT License') && lic.includes('Permission is hereby granted, free of charge');
  const hasAiTrain = lic.includes('AI 模型训练') && lic.includes('改写') && lic.includes('评测');
  assertCheck('compliance', 'license_mit_and_ai_training_clause', hasMit && hasAiTrain, `MIT=${hasMit}, AI_training_and_adaptation=${hasAiTrain}`);
}

function checkUniqueness() {
  const fpPath = path.join(REPO_ROOT, '04_rubric/scenario_fingerprint.json');
  const files = walkFiles(REPO_ROOT).filter((f) => path.resolve(f) !== path.resolve(fpPath));
  const manifest = {};
  const combinedHash = crypto.createHash('sha256');

  for (const f of files) {
    const rel = path.relative(REPO_ROOT, f).split(path.sep).join('/');
    const h = sha256File(f);
    manifest[rel] = { sha256: h, bytes: fs.statSync(f).size };
    combinedHash.update(`${rel}:${h}\n`);
  }

  const fingerprint = {
    schema_version: '1.0.0',
    order_id: 10891,
    scenario_id: '#01902',
    scenario_tag: 'dashboard-financial-statements',
    difficulty: 'hard',
    project_slug: 'financial-statements-dashboard-01902',
    brand_title: '明账通 (LedgerLens CFO)',
    fictional_entity: {
      name_zh: '恒川精工集团',
      name_en: 'Hengchuan Precision Manufacturing Group',
      code: 'SYN-01902',
      seed: 1902,
      period_range: '2023Q1-2025Q4',
      planted_turning_points: ['2024Q3:ar_turnover_slowdown', '2025Q1:gross_margin_recovery'],
    },
    repo_tree_sha256: combinedHash.digest('hex'),
    files_count: Object.keys(manifest).length,
    files: manifest,
  };

  fs.writeFileSync(fpPath, JSON.stringify(fingerprint, null, 2) + '\n', 'utf8');
  assertCheck(
    'uniqueness',
    'scenario_fingerprint_written',
    fs.existsSync(fpPath) && fingerprint.files_count >= 18,
    `written 04_rubric/scenario_fingerprint.json (files=${fingerprint.files_count}, tree_sha256=${fingerprint.repo_tree_sha256.slice(0, 16)}...)`
  );
}

const args = new Set(process.argv.slice(2));
const runAll = args.size === 0;

if (runAll || args.has('--check-structure')) checkStructure();
if (runAll || args.has('--check-rubric')) checkRubric();
if (runAll || args.has('--check-math')) checkMath();
if (runAll || args.has('--check-compliance')) checkCompliance();
if (runAll || args.has('--check-uniqueness')) checkUniqueness();

const passed = assertions.filter((a) => a.passed).length;
const failed = assertions.filter((a) => !a.passed).length;
console.log(`\n=== SUMMARY: ${passed}/${assertions.length} PASSED, ${failed} FAILED ===`);
process.exit(failed === 0 ? 0 : 1);
