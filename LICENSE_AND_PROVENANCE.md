# 素材来源、原创溯源与 AI 训练/评测授权声明（LICENSE & PROVENANCE）

- **项目名称**：明账通（LedgerLens CFO）制造业集团三表联动与杜邦分析财务报表看板
- **对应任务**：ClawHunt `#10891` · `[客户代发] B1 Visual Coding 数据看板·财务报表·困难·#01902`
- **场景唯一标识**：`dashboard-financial-statements-01902`
- **版权与交付声明日期**：2026-12-26

---

## 一、明确授权条款（覆盖 AI 模型训练、评测与改写加工）

本项目仓库内的全部文件（包括但不限于需求文档、数据生成脚本、合成数据、前端 HTML/CSS/JS/SVG 源代码、二元 Rubric 验收标准、自动化核验脚本与文档说明）均采用 **MIT License** 与 **CC-BY-4.0 兼容开放条款** 授权交付，并在此作出如下明确书面授权：

1. **允许用于 AI 模型训练与微调**：授权委托方、平台方及其关联合作方将本项目全部内容（含文本、代码、数据结构、评测标准与派生表示）用于大语言模型、代码模型、多模态视觉编程模型的预训练、后训练（SFT/RLHF/RLVR）、蒸馏、基准评测与研究分析。
2. **允许自由改写、改编与二次加工**：授权对本项目需求文本、合成数据参数、参考实现与 Rubric 条款进行任意形式的改写、翻译、重构、格式转换、难度调优及衍生题集构建，无需另行征得作者同意。
3. **全球、永久、免版税、不可撤销**：上述用于 AI 模型训练、评测与改写加工的许可在适用法律允许的最大范围内为全球性、永久性、免版税且不可撤销的授权。

### MIT License

```text
MIT License

Copyright (c) 2026 LedgerLens CFO Benchmark Author (Task #10891 / #01902)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 二、逐文件原创来源台账

本项目 **100% 为针对 `#01902` 场景从零原创编写**，不包含任何第三方闭源库、付费字体、受版权限制的图片/图标集或从真实上市公司抓取的财报数据。

| 文件路径 | 类别 | 来源与生成方式 | 第三方依赖 |
|---|---|---|---|
| `README.md` | 总览文档 | 本单原创编写 | 无 |
| `LICENSE_AND_PROVENANCE.md` | 授权与溯源 | 本单原创编写 | 无 |
| `01_prompt/requirements.md` | 原始委托需求（R1–R3 / REQ-01..18） | 本单原创编写 | 无 |
| `02_inputs/generate_financial_model.py` | 合成财报生成与验证脚本 | 本单原创编写（仅用 Python 3 标准库，`seed=1902`） | 无（纯标准库） |
| `02_inputs/statements_12q.json` | 12 季度 + 3 财年合成三表数据 | 由 `generate_financial_model.py` 确定性生成 | 无 |
| `02_inputs/statements_summary.csv` | 三表核心指标摘要 CSV | 由 `generate_financial_model.py` 确定性生成 | 无 |
| `02_inputs/accounting_rules.json` | 会计公式、容差与预警规则基准 | 由 `generate_financial_model.py` 确定性生成 | 无 |
| `02_inputs/layout_wireframe.svg` | 6 分区视觉架构线框图与设计令牌参考稿 | 由 `generate_financial_model.py` 确定性生成 | 无 |
| `02_inputs/checksums.json` | 输入素材 SHA-256 锁定清单 | 由 `generate_financial_model.py` 确定性生成 | 无 |
| `03_reference_solution/index.html` | 参考成品主入口 | 本单原创编写（纯原生 HTML5） | 无 |
| `03_reference_solution/styles/cfo.css` | 审计级样式表 | 本单原创编写（纯原生 CSS3，系统字体栈） | 无 |
| `03_reference_solution/src/accounting_engine.js` | 纯函数会计核算与压力测试引擎 | 本单原创编写（纯 ES2022 模块） | 无 |
| `03_reference_solution/src/finance_svg.js` | 原生 SVG 财务图表渲染库 | 本单原创编写（纯原生 SVG 字符串/DOM 生成） | 无 |
| `03_reference_solution/src/app.js` | 前端交互状态管理与导出模块 | 本单原创编写（纯 ES2022 模块） | 无 |
| `03_reference_solution/data/statements_12q.json` | 前端运行时数据副本 | 与 `02_inputs/statements_12q.json` SHA-256 逐字节一致 | 无 |
| `03_reference_solution/data/accounting_rules.json` | 前端运行时规则副本 | 与 `02_inputs/accounting_rules.json` SHA-256 逐字节一致 | 无 |
| `03_reference_solution/BUILD_AND_RUN.md` | 构建运行与需求映射文档 | 本单原创编写 | 无 |
| `04_rubric/rubric.json` | 32 条二元「是/否」机器可读标准 | 本单原创编写 | 无 |
| `04_rubric/rubric.md` | 32 条二元标准说明文档 | 本单原创编写 | 无 |
| `04_rubric/verify_solution.mjs` | Node.js 零依赖自动化核验脚本 | 本单原创编写（仅用 Node 18+ 内置模块） | 无（纯内置模块） |
| `04_rubric/scenario_fingerprint.json` | 场景查重指纹与全仓 SHA-256 | 由 `verify_solution.mjs --check-uniqueness` 自动生成 | 无 |
| `04_rubric/verification_report.md` | 干净环境复测原始命令与日志 | 实测运行记录 | 无 |

---

## 三、合规与脱敏自检声明

1. **零真实企业与生产数据**：实体「恒川精工集团（Hengchuan Precision Manufacturing Group，代码 `SYN-01902`）」为完全虚构的精密制造企业，全部财务科目数值均由固定种子 `seed=1902` 数学模型合成，与任何现实中上市公司或非上市企业无关。
2. **零个人隐私（PII）与有效凭据**：全仓库不包含真实姓名、身份证号、手机号、邮箱、银行卡号、API Key、Token 或私钥。
3. **零外部网络与 CDN 依赖**：`03_reference_solution/` 下所有 HTML、CSS、JS 代码均不包含任何外部 `http://` 或 `https://` 资源引用（无 Google Fonts、无 jsDelivr/unpkg/cdnjs），完全支持断网环境离线启动运行。
4. **可复现校验**：上述全部合规项均纳入 `node 04_rubric/verify_solution.mjs --check-compliance` 与 `python3 02_inputs/generate_financial_model.py --verify` 自动化强制校验。
