# 明账通（LedgerLens CFO）— 制造业集团三表联动与杜邦分析财务报表看板

> **任务包标识**：`B1 Visual Coding 数据看板 · 财务报表 · 困难 · #01902`（ClawHunt `#10891`）  
> **技术栈**：纯原生 HTML5 + CSS3 + ES2022 + 原生 SVG（零外部 CDN、零 npm 构建依赖、离线可启动）  
> **虚构实体**：恒川精工集团（Hengchuan Precision Manufacturing Group，`SYN-01902`，固定种子 `seed=1902` 合成脱敏）

---

## 一、四部分完整目录结构

```text
financial-statements-dashboard-01902/
├── README.md                                  # 本总览与一键复测命令
├── LICENSE_AND_PROVENANCE.md                  # 逐文件原创台账、MIT 许可与 AI 训练/改写授权声明
├── 01_prompt/
│   └── requirements.md                        # 模拟真实 3 轮递进委托书（REQ-01..REQ-18）
├── 02_inputs/
│   ├── generate_financial_model.py            # 固定种子(seed=1902)确定性三表财务模型生成与验证脚本
│   ├── statements_12q.json                    # 2023Q1–2025Q4 共 12 季度 + FY2023–FY2025 完整三表
│   ├── statements_summary.csv                 # 核心指标摘要 CSV
│   ├── accounting_rules.json                  # 会计公式、容差、预警阈值与压力测试边界
│   ├── layout_wireframe.svg                   # 6 分区视觉架构线框图与 WCAG AA 设计令牌参考稿
│   └── checksums.json                         # 输入素材 SHA-256 锁定清单
├── 03_reference_solution/
│   ├── index.html                             # 看板主入口
│   ├── styles/cfo.css                         # 审计级浅色样式表（tabular-nums / 三断点响应式 / 打印样式）
│   ├── src/accounting_engine.js               # 纯函数三表勾稽、瀑布归因、杜邦拆解与压力测试引擎
│   ├── src/finance_svg.js                     # 原生 SVG 瀑布图、杜邦树、FCF 双轴图、趋势与对比图
│   ├── src/app.js                             # 口径/期间切换、可折叠三表、公式溯源气泡与 CSV/MD 导出
│   ├── data/statements_12q.json               # 前端运行时数据副本（与 02_inputs 逐字节同步）
│   ├── data/accounting_rules.json             # 前端运行时规则副本（与 02_inputs 逐字节同步）
│   └── BUILD_AND_RUN.md                       # 零构建运行说明与 REQ-01..REQ-18 源码逐条对照表
└── 04_rubric/
    ├── rubric.json                            # 32 条严格二元「是/否」达标项（视觉10/功能12/定量10）
    ├── rubric.md                              # 32 条验收 Rubric 人类可读清单
    ├── verify_solution.mjs                    # Node.js 18+ 零依赖全自动核验脚本
    ├── scenario_fingerprint.json              # 场景查重指纹与全仓 SHA-256 清单
    └── verification_report.md                 # 全新临时目录（mktemp -d）复测原始命令与完整日志
```

---

## 二、核心工程亮点

1. **CPA 级三表严格勾稽（0.0000 万元误差）**：采用整数 `0.01 万元` 复式记账建模，12 个季度及 3 个完整财年全部精确满足 `资产 ≡ 负债 + 所有者权益`、`期末货币资金 ≡ 期初 + CFO + CFI + CFF`、`期末未分配利润 ≡ 期初 + 净利润 - 股利` 及 `ROE ≡ 净利率 × 总资产周转率 × 权益乘数`；并真实植入 **`2024Q3` 应收账款周转放缓**与 **`2025Q1` 毛利率修复**两大经营转折点。
2. **四维原生 SVG 交互分析**：三表可展开折叠树形明细（附单元格公式与跨表勾稽气泡）、YoY/QoQ 净利润归因瀑布图（因子之和严格闭合）、三级交互式杜邦分析树（点击联动 12 季度历史趋势并一键定位报表科目）、现金流质量与 FCF 双轴图（带 `1.0x` 参考线与 `2024Q3` 异常红圈）。
3. **营运资金（CCC）与原料成本压力测试台**：4 组滑块与数字直输双向绑定（带非法/越界安全钳位），毫秒级重算 CCC、营运资金现金流、净利润、FCF、流动性过桥融资需求及 60% 资产负债率红线预警，支持一键导出标准三表 CSV 与结构化 Markdown 体检摘要。

---

## 三、环境要求与一键启动 / 复测

- **环境要求**：`python3`（3.10+ 标准库）、`node`（18+）、任意现代浏览器。

### 1. 启动参考成品
```bash
python3 -m http.server 8090 -d 03_reference_solution
# 浏览器访问 http://127.0.0.1:8090/
```

### 2. 一键全量自动化复测
```bash
python3 02_inputs/generate_financial_model.py --verify
node 04_rubric/verify_solution.mjs --check-structure --check-rubric --check-math --check-compliance
node 04_rubric/verify_solution.mjs --check-uniqueness
```
