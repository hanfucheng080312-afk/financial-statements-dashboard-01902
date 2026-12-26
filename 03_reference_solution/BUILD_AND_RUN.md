# 构建运行说明与需求映射表（BUILD & RUN）

## 一、零构建运行环境要求

本参考成品采用**纯原生 HTML5 + CSS3 + ES2022 + 原生 SVG** 实现，无任何 `npm install`、`webpack/vite` 打包步骤、无外部 CDN、无第三方在线字体与后端数据库依赖。

- **Python**：`3.10+`（仅用于标准库 `http.server` 与复现 `02_inputs/generate_financial_model.py`）
- **Node.js**：`18+`（仅用于运行 `04_rubric/verify_solution.mjs` 自动化核验脚本）
- **浏览器**：任意现代桌面/移动浏览器（Chrome / Edge / Firefox / Safari）

## 二、干净环境一键启动

在仓库根目录 `financial-statements-dashboard-01902/` 下执行：

```bash
python3 -m http.server 8090 -d 03_reference_solution
```

随后访问：`http://127.0.0.1:8090/`

可使用 `curl` 快速核验静态资源全部返回 `HTTP 200`：

```bash
for p in "" "styles/cfo.css" "src/accounting_engine.js" "src/finance_svg.js" "src/app.js" "data/statements_12q.json" "data/accounting_rules.json"; do
  curl -sfI "http://127.0.0.1:8090/$p" | head -n 1
done
```

---

## 三、需求条款（`REQ-01`–`REQ-18`）与源码实现逐条对照表

| 需求编号 | 需求摘要 | 实现文件与核心函数/选择器 | 交互验证入口 |
|---|---|---|---|
| `REQ-01` | 审计级浅色框架与三断点响应式布局 | `index.html`、`styles/cfo.css`（`@media max-width: 1279px / 767px`、`@media print`） | 调整视口宽 `1440px / 1024px / 390px` 及打印预览 |
| `REQ-02` | 顶部实时会计勾稽校验盾牌 | `src/accounting_engine.js:computeReconciliation`、`src/app.js:renderReconcileStrip` | 页面顶部深蓝勾稽条 `#reconcile-strip` |
| `REQ-03` | 单季 / 累计 YTD / 年度三口径与期间切换 | `src/accounting_engine.js:buildPeriodView,getComparativeViews`、`src/app.js:setScope` | 顶部 `#scope-tabs` + `#period-select` |
| `REQ-04` | 六维 CFO 核心 KPI 卡片 + 迷你趋势线 | `src/app.js:renderKpiCards`、`src/finance_svg.js:renderSparklineSVG` | `#kpi-grid` 6 张 KPI 卡片 |
| `REQ-05` | 三大报表可展开折叠树形明细表 | `src/accounting_engine.js:buildStatementRows`、`src/app.js:renderStatementTable` | `#statement-tabs`、`#btn-expand-all`、`#btn-collapse-all` |
| `REQ-06` | 科目关键字过滤与公式/跨表勾稽气泡 | `src/app.js:renderStatementTable,updateFormulaInspector,showTooltip` | `#stmt-search`、悬停/聚焦任意行及底部 `#formula-inspector` |
| `REQ-07` | 原生 SVG 净利润变动归因瀑布图（YoY/QoQ） | `src/accounting_engine.js:computeWaterfall`、`src/finance_svg.js:renderWaterfallSVG` | `#waterfall-mode-tabs`、`#waterfall-stage`、`#waterfall-footnote` |
| `REQ-08` | 交互式杜邦分析树与恒等式误差核验 | `src/accounting_engine.js:computeDuPontTree`、`src/finance_svg.js:renderDuPontTreeSVG` | `#dupont-tree-stage` |
| `REQ-09` | 杜邦节点点击联动 12 季度趋势与科目跳转 | `src/accounting_engine.js:getMetricHistory`、`src/finance_svg.js:renderMetricTrendSVG`、`src/app.js:renderDuPontSection` | 点击任意 `.dupont-node` + `#btn-jump-stmt` |
| `REQ-10` | 现金流质量与 FCF 双轴 SVG 图 + 异常红圈 | `src/finance_svg.js:renderCashFlowDualAxisSVG`、`src/app.js:renderCashFlowSection` | `#cf-granularity-tabs`、`#cashflow-stage` |
| `REQ-11` | 2024Q3 回款放缓与 2025Q1 毛利修复自动检出 | `src/accounting_engine.js:detectTurningPoints`、`src/app.js:renderAlerts` | 顶部 `#alerts-grid` 点击可一键下钻对应季度 |
| `REQ-12` | 4 组营运资金与原料成本压力测试滑块与预设 | `index.html`（`#range-dso..mat`、`#input-dso..mat`）、`src/app.js:bindStaticEvents` | 五号压力测试台滑块与 3 个 `[data-preset]` 按钮 |
| `REQ-13` | 压力测试实时重算与 60% 资产负债率红线预警 | `src/accounting_engine.js:runStressTest,evaluateDebtRedline`、`src/app.js:renderStressSection` | `#stress-risk-banner`、`#stress-metrics-grid` |
| `REQ-14` | 压力模拟与基准对比原生 SVG 条形图 | `src/finance_svg.js:renderStressCompareSVG` | `#stress-chart-stage` |
| `REQ-15` | 一键导出当期标准三表 UTF-8 BOM CSV | `src/accounting_engine.js:exportStatementsCSV`、`src/app.js:#btn-export-csv` | 顶部「导出三表 CSV」按钮 |
| `REQ-16` | 一键导出与复制财务健康体检 Markdown 摘要 | `src/accounting_engine.js:exportHealthSummaryMarkdown`、`src/app.js:#btn-export-md` | 顶部「导出体检摘要」→ 弹窗复制 / 下载 `.md` |
| `REQ-17` | 边界输入钳位防崩溃与缺失对比期容错 | `src/accounting_engine.js:runStressTest,safePctChange`、`src/app.js:bootstrap` | 压力输入框填极端/非法值触发 `#stress-validation-msg` |
| `REQ-18` | ARIA 语义角色、键盘全操作与对比度基线 | `index.html`（`role="tablist"`, `aria-live`, `.skip-link`）、`styles/cfo.css`（`:focus-visible`） | `Tab` / `Enter` / `Space` / `Escape` 全流程操作 |
