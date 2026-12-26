#!/usr/bin/env python3
"""
Deterministic 12-Quarter Financial Statements Model Generator
Project: 明账通 (LedgerLens CFO) — 恒川精工集团 (Hengchuan Precision Manufacturing Group)
Task ID: #10891 / Scenario #01902 (B1 Visual Coding · Financial Statements Dashboard · Hard)
Seed: 1902 (100% synthetic, zero external dependencies, exact double-entry reconciliation)

Usage:
  python3 02_inputs/generate_financial_model.py          # Generate all 02_inputs artifacts & sync to 03_reference_solution/data
  python3 02_inputs/generate_financial_model.py --verify # Re-generate in memory and verify byte-exact SHA-256 against disk
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import random
import sys
from pathlib import Path
from typing import Any

SEED = 1902
SCALE = 100  # integer units of 0.01 万元 (100 元) for exact arithmetic

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
REF_DATA_DIR = REPO_ROOT / "03_reference_solution" / "data"


def to_int(wan: float) -> int:
    """Convert 万元 float to integer 0.01 万元."""
    return int(round(wan * SCALE))


def from_int(units: int) -> float:
    """Convert integer 0.01 万元 back to exact 2-decimal float."""
    return round(units / SCALE, 2)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_accounting_rules() -> dict[str, Any]:
    return {
        "schema_version": "1.0.0",
        "scenario_id": "01902",
        "order_id": 10891,
        "seed": SEED,
        "company": {
            "name_zh": "恒川精工集团",
            "name_en": "Hengchuan Precision Manufacturing Group",
            "stock_code_fictional": "SYN-01902",
            "industry": "精密制造与工业母机传动部件",
            "reporting_standard": "中国企业会计准则（模拟合成脱敏口径）",
            "currency": "CNY",
            "unit": "万元",
            "disclaimer": "本数据集为固定种子(seed=1902)程序生成的100%虚构合成企业财务数据，不关联任何真实上市公司或个人隐私。"
        },
        "reconciliation_tolerances": {
            "balance_sheet_max_diff_wan": 0.01,
            "cash_flow_max_diff_wan": 0.01,
            "retained_earnings_max_diff_wan": 0.01,
            "dupont_roe_max_diff": 0.0001,
            "waterfall_sum_max_diff_wan": 0.01
        },
        "formulas": {
            "gross_profit": "营业收入 - 营业成本",
            "gross_margin": "毛利 / 营业收入",
            "operating_profit": "毛利 - 研发费用 - 销售费用 - 管理费用 - 财务费用 + 其他收益",
            "net_income": "营业利润 - 所得税费用",
            "net_margin": "净利润 / 营业收入",
            "total_assets": "流动资产合计 + 非流动资产合计",
            "total_liabilities": "流动负债合计 + 非流动负债合计",
            "total_equity": "实收资本 + 资本公积 + 未分配利润",
            "balance_sheet_identity": "资产总计 ≡ 负债合计 + 所有者权益合计",
            "cfo_indirect": "净利润 + 折旧与摊销 - Δ应收账款 - Δ存货 - Δ其他流动资产 + Δ应付账款 + Δ其他流动负债 + Δ其他非流动负债",
            "cfi": "-资本开支(购建固定及无形资产) + 其他投资现金流",
            "cff": "Δ短期借款 + Δ长期借款 - 分配股利支付的现金",
            "cash_flow_identity": "期末货币资金 ≡ 期初货币资金 + CFO + CFI + CFF",
            "retained_earnings_identity": "期末未分配利润 ≡ 期初未分配利润 + 净利润 - 分配股利",
            "fcf": "经营活动现金流净额(CFO) - 资本开支(CapEx)",
            "cash_to_net_income": "经营活动现金流净额(CFO) / 净利润",
            "dupont_roe": "ROE = 销售净利率 × 总资产周转率 × 权益乘数",
            "dupont_roe_annualized": "年化ROE = 销售净利率 × 年化总资产周转率 × 权益乘数 (单季年化系数=4, 年度=1)",
            "dso": "(期末应收账款 / 当期营业收入) × 期间天数 (单季90天, 年度360天)",
            "dio": "(期末存货 / 当期营业成本) × 期间天数 (单季90天, 年度360天)",
            "dpo": "(期末应付账款 / 当期营业成本) × 期间天数 (单季90天, 年度360天)",
            "ccc": "现金转换周期(CCC) = DSO + DIO - DPO",
            "debt_to_asset_ratio": "负债合计 / 资产总计"
        },
        "alert_thresholds": {
            "ar_slowdown_dso_qoq_jump_days": 15.0,
            "ar_slowdown_dso_abs_days": 82.0,
            "ar_slowdown_cfo_to_ni_min": 0.65,
            "gross_margin_recovery_qoq_pp": 2.5,
            "debt_ratio_redline_pct": 60.0,
            "min_safe_cash_wan": 20000.0
        },
        "stress_test_bounds": {
            "dso_delta_days": {"min": -25, "max": 35, "step": 1, "default": 0},
            "dio_delta_days": {"min": -25, "max": 35, "step": 1, "default": 0},
            "dpo_delta_days": {"min": -20, "max": 25, "step": 1, "default": 0},
            "material_cost_pct": {"min": -10, "max": 10, "step": 0.5, "default": 0}
        },
        "planted_turning_points": [
            {
                "id": "TP-2024Q3-AR",
                "period": "2024Q3",
                "type": "ar_turnover_slowdown",
                "severity": "warning",
                "title": "2024Q3 应收账款周转放缓预警",
                "summary": "下游整机大客户结算账期阶段性拉长，DSO 环比跃升超 20 天至约 89 天，应收账款占用显著增加导致当季 CFO 与净现比明显承压。"
            },
            {
                "id": "TP-2025Q1-GM",
                "period": "2025Q1",
                "type": "gross_margin_recovery",
                "severity": "positive",
                "title": "2025Q1 毛利率修复拐点",
                "summary": "高附加值五轴主轴产品放量叠加特种合金原材料价格回落，综合毛利率较 2024Q4 谷底显著修复逾 3.5 个百分点，盈利能力重回上行通道。"
            }
        ]
    }


def generate_dataset() -> dict[str, Any]:
    rng = random.Random(SEED)

    # Opening balance sheet: 2022Q4 (all in integer 0.01 万元)
    # Realistic heavy-asset precision CNC manufacturing capital structure (~59.8% opening debt ratio,
    # steadily deleveraging toward ~50% by 2025Q4; stays strictly <60% in all historical quarters
    # while allowing extreme working-capital + cost stress tests to genuinely breach the 60% redline)
    bs_prev = {
        "cash": to_int(42800.00),
        "accounts_receivable": to_int(36500.00),
        "inventory": to_int(29400.00),
        "other_current_assets": to_int(8300.00),
        "fixed_assets_net": to_int(118600.00),
        "intangible_assets": to_int(16400.00),
        "other_non_current_assets": to_int(12000.00),
        "short_term_debt": to_int(32000.00),
        "accounts_payable": to_int(28500.00),
        "other_current_liabilities": to_int(14500.00),
        "long_term_debt": to_int(74000.00),
        "other_non_current_liabilities": to_int(9000.00),
        "paid_in_capital": to_int(64000.00),
        "capital_reserve": to_int(10000.00),
        "retained_earnings": to_int(32000.00),
    }

    def summarize_bs(raw: dict[str, int]) -> dict[str, float]:
        tca = (
            raw["cash"]
            + raw["accounts_receivable"]
            + raw["inventory"]
            + raw["other_current_assets"]
        )
        tnca = (
            raw["fixed_assets_net"]
            + raw["intangible_assets"]
            + raw["other_non_current_assets"]
        )
        ta = tca + tnca
        tcl = (
            raw["short_term_debt"]
            + raw["accounts_payable"]
            + raw["other_current_liabilities"]
        )
        tncl = raw["long_term_debt"] + raw["other_non_current_liabilities"]
        tl = tcl + tncl
        te = raw["paid_in_capital"] + raw["capital_reserve"] + raw["retained_earnings"]
        assert ta == tl + te, f"Balance sheet mismatch: {ta} != {tl} + {te}"
        return {
            "cash": from_int(raw["cash"]),
            "accounts_receivable": from_int(raw["accounts_receivable"]),
            "inventory": from_int(raw["inventory"]),
            "other_current_assets": from_int(raw["other_current_assets"]),
            "total_current_assets": from_int(tca),
            "fixed_assets_net": from_int(raw["fixed_assets_net"]),
            "intangible_assets": from_int(raw["intangible_assets"]),
            "other_non_current_assets": from_int(raw["other_non_current_assets"]),
            "total_non_current_assets": from_int(tnca),
            "total_assets": from_int(ta),
            "short_term_debt": from_int(raw["short_term_debt"]),
            "accounts_payable": from_int(raw["accounts_payable"]),
            "other_current_liabilities": from_int(raw["other_current_liabilities"]),
            "total_current_liabilities": from_int(tcl),
            "long_term_debt": from_int(raw["long_term_debt"]),
            "other_non_current_liabilities": from_int(raw["other_non_current_liabilities"]),
            "total_non_current_liabilities": from_int(tncl),
            "total_liabilities": from_int(tl),
            "paid_in_capital": from_int(raw["paid_in_capital"]),
            "capital_reserve": from_int(raw["capital_reserve"]),
            "retained_earnings": from_int(raw["retained_earnings"]),
            "total_equity": from_int(te),
        }

    opening_bs = summarize_bs(bs_prev)

    # Quarter drivers: (period, year, quarter, base_rev_wan, target_gm, target_dso, target_dio, target_dpo, capex_wan, delta_std_wan, delta_ltd_wan, div_wan)
    quarter_specs = [
        # 2023: steady baseline precision manufacturing growth
        ("2023Q1", 2023, 1, 47200, 0.308, 64.0, 74.0, 68.0, 5800,  500, -1000,    0),
        ("2023Q2", 2023, 2, 51800, 0.312, 65.0, 73.0, 69.0, 6400,  800,  1500, 4200),
        ("2023Q3", 2023, 3, 54600, 0.315, 65.5, 72.0, 69.5, 6900, -400,  -500,    0),
        ("2023Q4", 2023, 4, 59400, 0.311, 63.0, 70.0, 70.0, 7200, -600, -1500,    0),
        # 2024: raw material cost squeeze + Q3 AR turnover slowdown turning point
        ("2024Q1", 2024, 1, 52400, 0.296, 65.0, 75.0, 69.0, 6500,  600,  1000,    0),
        ("2024Q2", 2024, 2, 57800, 0.289, 66.5, 76.5, 68.5, 7400, 1200,  2000, 6900),
        ("2024Q3", 2024, 3, 60200, 0.281, 89.2, 81.0, 67.0, 7800, 3200,  1800,    0),  # Turning Point 1: AR slowdown
        ("2024Q4", 2024, 4, 64800, 0.274, 78.5, 77.0, 68.5, 7100, -800, -1200,    0),  # Gross margin trough
        # 2025: Q1 Gross Margin recovery turning point + AR recovery + strong cash generation
        ("2025Q1", 2025, 1, 58600, 0.313, 71.0, 73.0, 70.0, 6600, -1500, -1000,   0),  # Turning Point 2: GM recovery (+3.9pp QoQ)
        ("2025Q2", 2025, 2, 63900, 0.322, 66.0, 70.5, 71.0, 7200, -1200, -1500, 5600),
        ("2025Q3", 2025, 3, 66800, 0.330, 63.5, 68.5, 71.5, 7500, -1000, -1800,   0),
        ("2025Q4", 2025, 4, 72400, 0.337, 61.5, 67.0, 72.0, 8100, -1200, -2000,   0),
    ]

    quarters: list[dict[str, Any]] = []
    raw_bs_history: dict[str, dict[str, int]] = {"2022Q4": dict(bs_prev)}

    for (
        period,
        year,
        q_num,
        base_rev,
        target_gm,
        target_dso,
        target_dio,
        target_dpo,
        base_capex,
        d_std_wan,
        d_ltd_wan,
        div_wan,
    ) in quarter_specs:
        # Small deterministic noise from seed=1902
        rev_jitter = rng.uniform(-0.008, 0.008)
        gm_jitter = rng.uniform(-0.0015, 0.0015)

        revenue = to_int(base_rev * (1.0 + rev_jitter))
        gm_eff = target_gm + gm_jitter
        cost_of_revenue = int(round(revenue * (1.0 - gm_eff)))
        gross_profit = revenue - cost_of_revenue

        rd_ratio = 0.064 + (0.004 if year == 2025 else 0.0) + rng.uniform(-0.0015, 0.0015)
        sell_ratio = 0.048 + rng.uniform(-0.0015, 0.0015)
        admin_ratio = 0.052 - (0.002 if year == 2025 else 0.0) + rng.uniform(-0.0015, 0.0015)

        rd_expense = int(round(revenue * rd_ratio))
        selling_expense = int(round(revenue * sell_ratio))
        admin_expense = int(round(revenue * admin_ratio))

        beg_total_debt = bs_prev["short_term_debt"] + bs_prev["long_term_debt"]
        # Quarterly net finance cost (~1.05% of debt minus ~0.35% interest income on cash)
        finance_expense = int(round(beg_total_debt * 0.0112 - bs_prev["cash"] * 0.0032))
        finance_expense = max(to_int(180.0), finance_expense)

        # Government R&D subsidy / VAT refund typical for precision manufacturing
        other_operating_income = to_int(420.0 + (year - 2023) * 65.0 + rng.uniform(-35.0, 45.0))

        operating_profit = (
            gross_profit
            - rd_expense
            - selling_expense
            - admin_expense
            - finance_expense
            + other_operating_income
        )

        # High-tech manufacturing effective tax rate ~15.2%–15.8%
        tax_rate = 0.155 + rng.uniform(-0.003, 0.003)
        income_tax = int(round(operating_profit * tax_rate))
        net_income = operating_profit - income_tax

        # D&A (embedded in COGS/OpEx, added back in indirect CFO)
        dep_fixed = int(round(bs_prev["fixed_assets_net"] * 0.031))
        amort_intang = int(round(bs_prev["intangible_assets"] * 0.042))
        da_expense = dep_fixed + amort_intang

        # CapEx & Investing CF
        capex_total = to_int(base_capex + rng.uniform(-120.0, 120.0))
        fixed_capex = int(round(capex_total * 0.84))
        intang_capex = capex_total - fixed_capex
        other_investing_cf = to_int(rng.uniform(-320.0, 180.0))

        fixed_assets_net = bs_prev["fixed_assets_net"] + fixed_capex - dep_fixed
        intangible_assets = bs_prev["intangible_assets"] + intang_capex - amort_intang
        other_non_current_assets = bs_prev["other_non_current_assets"] - other_investing_cf
        cfi = -capex_total + other_investing_cf

        # Working Capital Balances
        accounts_receivable = int(round(revenue * (target_dso / 90.0)))
        inventory = int(round(cost_of_revenue * (target_dio / 90.0)))
        other_current_assets = int(round(revenue * (0.165 + rng.uniform(-0.004, 0.004))))
        accounts_payable = int(round(cost_of_revenue * (target_dpo / 90.0)))
        other_current_liabilities = int(round(revenue * (0.285 + rng.uniform(-0.005, 0.005))))
        other_non_current_liabilities = bs_prev["other_non_current_liabilities"] + to_int(
            180.0 + rng.uniform(-60.0, 90.0)
        )

        # Indirect CFO
        delta_ar = accounts_receivable - bs_prev["accounts_receivable"]
        delta_inv = inventory - bs_prev["inventory"]
        delta_oca = other_current_assets - bs_prev["other_current_assets"]
        delta_ap = accounts_payable - bs_prev["accounts_payable"]
        delta_ocl = other_current_liabilities - bs_prev["other_current_liabilities"]
        delta_oncl = other_non_current_liabilities - bs_prev["other_non_current_liabilities"]

        working_capital_change = (
            -delta_ar - delta_inv - delta_oca + delta_ap + delta_ocl + delta_oncl
        )
        cfo = net_income + da_expense + working_capital_change

        # Financing CF & Equity rollforward
        delta_std = to_int(d_std_wan)
        delta_ltd = to_int(d_ltd_wan)
        dividends_paid = to_int(div_wan)

        short_term_debt = bs_prev["short_term_debt"] + delta_std
        long_term_debt = bs_prev["long_term_debt"] + delta_ltd
        paid_in_capital = bs_prev["paid_in_capital"]
        capital_reserve = bs_prev["capital_reserve"]
        retained_earnings = bs_prev["retained_earnings"] + net_income - dividends_paid

        cff = delta_std + delta_ltd - dividends_paid
        net_cash_change = cfo + cfi + cff
        cash = bs_prev["cash"] + net_cash_change
        fcf = cfo - capex_total

        bs_curr_raw = {
            "cash": cash,
            "accounts_receivable": accounts_receivable,
            "inventory": inventory,
            "other_current_assets": other_current_assets,
            "fixed_assets_net": fixed_assets_net,
            "intangible_assets": intangible_assets,
            "other_non_current_assets": other_non_current_assets,
            "short_term_debt": short_term_debt,
            "accounts_payable": accounts_payable,
            "other_current_liabilities": other_current_liabilities,
            "long_term_debt": long_term_debt,
            "other_non_current_liabilities": other_non_current_liabilities,
            "paid_in_capital": paid_in_capital,
            "capital_reserve": capital_reserve,
            "retained_earnings": retained_earnings,
        }

        bs_prev_sum = summarize_bs(bs_prev)
        bs_curr_sum = summarize_bs(bs_curr_raw)

        # Compute exact metrics & DuPont ratios
        avg_assets = (bs_prev_sum["total_assets"] + bs_curr_sum["total_assets"]) / 2.0
        avg_equity = (bs_prev_sum["total_equity"] + bs_curr_sum["total_equity"]) / 2.0
        rev_f = from_int(revenue)
        cogs_f = from_int(cost_of_revenue)
        gp_f = from_int(gross_profit)
        ni_f = from_int(net_income)
        cfo_f = from_int(cfo)
        fcf_f = from_int(fcf)

        gross_margin = gp_f / rev_f
        operating_margin = from_int(operating_profit) / rev_f
        net_margin = ni_f / rev_f
        asset_turnover = rev_f / avg_assets
        asset_turnover_ann = asset_turnover * 4.0
        equity_multiplier = avg_assets / avg_equity
        roe_period = ni_f / avg_equity
        roe_annualized = roe_period * 4.0

        dso = (bs_curr_sum["accounts_receivable"] / rev_f) * 90.0
        dio = (bs_curr_sum["inventory"] / cogs_f) * 90.0
        dpo = (bs_curr_sum["accounts_payable"] / cogs_f) * 90.0
        ccc = dso + dio - dpo
        debt_to_asset = bs_curr_sum["total_liabilities"] / bs_curr_sum["total_assets"]
        current_ratio = bs_curr_sum["total_current_assets"] / bs_curr_sum["total_current_liabilities"]
        cash_to_ni = cfo_f / ni_f

        # Strict assertions at generation time
        bs_diff = abs(bs_curr_sum["total_assets"] - (bs_curr_sum["total_liabilities"] + bs_curr_sum["total_equity"]))
        cf_diff = abs(bs_curr_sum["cash"] - (bs_prev_sum["cash"] + from_int(cfo) + from_int(cfi) + from_int(cff)))
        re_diff = abs(bs_curr_sum["retained_earnings"] - (bs_prev_sum["retained_earnings"] + ni_f - from_int(dividends_paid)))
        dupont_diff = abs(roe_annualized - (net_margin * asset_turnover_ann * equity_multiplier))
        assert bs_diff <= 0.001, f"{period} BS diff {bs_diff}"
        assert cf_diff <= 0.001, f"{period} CF diff {cf_diff}"
        assert re_diff <= 0.001, f"{period} RE diff {re_diff}"
        assert dupont_diff <= 1e-9, f"{period} DuPont diff {dupont_diff}"

        q_record = {
            "period": period,
            "year": year,
            "quarter": q_num,
            "days": 90,
            "annualize_factor": 4,
            "income_statement": {
                "revenue": rev_f,
                "cost_of_revenue": cogs_f,
                "gross_profit": gp_f,
                "rd_expense": from_int(rd_expense),
                "selling_expense": from_int(selling_expense),
                "admin_expense": from_int(admin_expense),
                "finance_expense": from_int(finance_expense),
                "other_operating_income": from_int(other_operating_income),
                "operating_profit": from_int(operating_profit),
                "income_tax": from_int(income_tax),
                "net_income": ni_f,
            },
            "balance_sheet": bs_curr_sum,
            "cash_flow": {
                "beginning_cash": bs_prev_sum["cash"],
                "net_income": ni_f,
                "depreciation_amortization": from_int(da_expense),
                "delta_accounts_receivable": from_int(-delta_ar),
                "delta_inventory": from_int(-delta_inv),
                "delta_other_current_assets": from_int(-delta_oca),
                "delta_accounts_payable": from_int(delta_ap),
                "delta_other_liabilities": from_int(delta_ocl + delta_oncl),
                "working_capital_change": from_int(working_capital_change),
                "cfo": cfo_f,
                "capex": from_int(-capex_total),
                "other_investing_cf": from_int(other_investing_cf),
                "cfi": from_int(cfi),
                "net_short_term_borrowing": from_int(delta_std),
                "net_long_term_borrowing": from_int(delta_ltd),
                "dividends_paid": from_int(-dividends_paid),
                "cff": from_int(cff),
                "net_cash_change": from_int(net_cash_change),
                "ending_cash": bs_curr_sum["cash"],
                "fcf": fcf_f,
            },
            "metrics": {
                "gross_margin": round(gross_margin, 6),
                "operating_margin": round(operating_margin, 6),
                "net_margin": round(net_margin, 6),
                "avg_assets": round(avg_assets, 2),
                "avg_equity": round(avg_equity, 2),
                "asset_turnover": round(asset_turnover, 6),
                "asset_turnover_annualized": round(asset_turnover_ann, 6),
                "equity_multiplier": round(equity_multiplier, 6),
                "roe_period": round(roe_period, 6),
                "roe_annualized": round(roe_annualized, 6),
                "dso": round(dso, 2),
                "dio": round(dio, 2),
                "dpo": round(dpo, 2),
                "ccc": round(ccc, 2),
                "debt_to_asset_ratio": round(debt_to_asset, 6),
                "current_ratio": round(current_ratio, 4),
                "cash_to_net_income": round(cash_to_ni, 4),
            },
            "reconciliation": {
                "balance_sheet_diff": round(bs_diff, 4),
                "cash_flow_diff": round(cf_diff, 4),
                "retained_earnings_diff": round(re_diff, 4),
                "dupont_diff": round(dupont_diff, 10),
                "all_balanced": True,
            },
        }
        quarters.append(q_record)
        raw_bs_history[period] = bs_curr_raw
        bs_prev = bs_curr_raw

    # Build annual rollups FY2023, FY2024, FY2025
    annuals: list[dict[str, Any]] = []
    for yr in (2023, 2024, 2025):
        qs = [q for q in quarters if q["year"] == yr]
        beg_bs_key = f"{yr - 1}Q4"
        beg_bs = summarize_bs(raw_bs_history[beg_bs_key])
        end_bs = qs[-1]["balance_sheet"]

        def sum_field(section: str, key: str) -> float:
            return round(sum(q[section][key] for q in qs), 2)

        is_yr = {k: sum_field("income_statement", k) for k in qs[0]["income_statement"].keys()}
        cf_yr = {
            "beginning_cash": beg_bs["cash"],
            "net_income": sum_field("cash_flow", "net_income"),
            "depreciation_amortization": sum_field("cash_flow", "depreciation_amortization"),
            "delta_accounts_receivable": sum_field("cash_flow", "delta_accounts_receivable"),
            "delta_inventory": sum_field("cash_flow", "delta_inventory"),
            "delta_other_current_assets": sum_field("cash_flow", "delta_other_current_assets"),
            "delta_accounts_payable": sum_field("cash_flow", "delta_accounts_payable"),
            "delta_other_liabilities": sum_field("cash_flow", "delta_other_liabilities"),
            "working_capital_change": sum_field("cash_flow", "working_capital_change"),
            "cfo": sum_field("cash_flow", "cfo"),
            "capex": sum_field("cash_flow", "capex"),
            "other_investing_cf": sum_field("cash_flow", "other_investing_cf"),
            "cfi": sum_field("cash_flow", "cfi"),
            "net_short_term_borrowing": sum_field("cash_flow", "net_short_term_borrowing"),
            "net_long_term_borrowing": sum_field("cash_flow", "net_long_term_borrowing"),
            "dividends_paid": sum_field("cash_flow", "dividends_paid"),
            "cff": sum_field("cash_flow", "cff"),
            "net_cash_change": sum_field("cash_flow", "net_cash_change"),
            "ending_cash": end_bs["cash"],
            "fcf": sum_field("cash_flow", "fcf"),
        }

        avg_assets = (beg_bs["total_assets"] + end_bs["total_assets"]) / 2.0
        avg_equity = (beg_bs["total_equity"] + end_bs["total_equity"]) / 2.0
        rev_f = is_yr["revenue"]
        cogs_f = is_yr["cost_of_revenue"]
        ni_f = is_yr["net_income"]
        net_margin = ni_f / rev_f
        asset_turnover = rev_f / avg_assets
        equity_multiplier = avg_assets / avg_equity
        roe = ni_f / avg_equity
        dso = (end_bs["accounts_receivable"] / rev_f) * 360.0
        dio = (end_bs["inventory"] / cogs_f) * 360.0
        dpo = (end_bs["accounts_payable"] / cogs_f) * 360.0
        ccc = dso + dio - dpo

        bs_diff = abs(end_bs["total_assets"] - (end_bs["total_liabilities"] + end_bs["total_equity"]))
        cf_diff = abs(end_bs["cash"] - (beg_bs["cash"] + cf_yr["cfo"] + cf_yr["cfi"] + cf_yr["cff"]))
        re_diff = abs(end_bs["retained_earnings"] - (beg_bs["retained_earnings"] + ni_f + cf_yr["dividends_paid"]))
        dupont_diff = abs(roe - (net_margin * asset_turnover * equity_multiplier))
        assert bs_diff <= 0.01 and cf_diff <= 0.01 and re_diff <= 0.01 and dupont_diff <= 1e-6

        annuals.append({
            "period": f"FY{yr}",
            "year": yr,
            "quarter": 0,
            "days": 360,
            "annualize_factor": 1,
            "income_statement": is_yr,
            "balance_sheet": end_bs,
            "cash_flow": cf_yr,
            "metrics": {
                "gross_margin": round(is_yr["gross_profit"] / rev_f, 6),
                "operating_margin": round(is_yr["operating_profit"] / rev_f, 6),
                "net_margin": round(net_margin, 6),
                "avg_assets": round(avg_assets, 2),
                "avg_equity": round(avg_equity, 2),
                "asset_turnover": round(asset_turnover, 6),
                "asset_turnover_annualized": round(asset_turnover, 6),
                "equity_multiplier": round(equity_multiplier, 6),
                "roe_period": round(roe, 6),
                "roe_annualized": round(roe, 6),
                "dso": round(dso, 2),
                "dio": round(dio, 2),
                "dpo": round(dpo, 2),
                "ccc": round(ccc, 2),
                "debt_to_asset_ratio": round(end_bs["total_liabilities"] / end_bs["total_assets"], 6),
                "current_ratio": round(end_bs["total_current_assets"] / end_bs["total_current_liabilities"], 4),
                "cash_to_net_income": round(cf_yr["cfo"] / ni_f, 4),
            },
            "reconciliation": {
                "balance_sheet_diff": round(bs_diff, 4),
                "cash_flow_diff": round(cf_diff, 4),
                "retained_earnings_diff": round(re_diff, 4),
                "dupont_diff": round(dupont_diff, 10),
                "all_balanced": True,
            },
        })

    return {
        "meta": {
            "schema_version": "1.0.0",
            "scenario_id": "01902",
            "order_id": 10891,
            "seed": SEED,
            "company_name_zh": "恒川精工集团",
            "company_name_en": "Hengchuan Precision Manufacturing Group",
            "unit": "万元",
            "currency": "CNY",
            "period_range": "2023Q1-2025Q4",
            "quarters_count": len(quarters),
            "annuals_count": len(annuals),
            "synthetic_notice": "100% synthetic deterministic dataset generated by generate_financial_model.py (seed=1902)."
        },
        "opening_balance_2022Q4": opening_bs,
        "quarters": quarters,
        "annuals": annuals,
    }


def render_csv(dataset: dict[str, Any]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow([
        "period",
        "scope",
        "revenue_wan",
        "cost_of_revenue_wan",
        "gross_profit_wan",
        "gross_margin_pct",
        "operating_profit_wan",
        "net_income_wan",
        "net_margin_pct",
        "total_assets_wan",
        "total_liabilities_wan",
        "total_equity_wan",
        "debt_to_asset_pct",
        "cash_wan",
        "accounts_receivable_wan",
        "inventory_wan",
        "accounts_payable_wan",
        "cfo_wan",
        "cfi_wan",
        "cff_wan",
        "fcf_wan",
        "cash_to_net_income",
        "roe_annualized_pct",
        "asset_turnover_annualized",
        "equity_multiplier",
        "dso_days",
        "dio_days",
        "dpo_days",
        "ccc_days",
    ])
    for scope, rows in (("quarter", dataset["quarters"]), ("annual", dataset["annuals"])):
        for r in rows:
            ins = r["income_statement"]
            bs = r["balance_sheet"]
            cf = r["cash_flow"]
            m = r["metrics"]
            writer.writerow([
                r["period"],
                scope,
                f"{ins['revenue']:.2f}",
                f"{ins['cost_of_revenue']:.2f}",
                f"{ins['gross_profit']:.2f}",
                f"{m['gross_margin'] * 100:.2f}",
                f"{ins['operating_profit']:.2f}",
                f"{ins['net_income']:.2f}",
                f"{m['net_margin'] * 100:.2f}",
                f"{bs['total_assets']:.2f}",
                f"{bs['total_liabilities']:.2f}",
                f"{bs['total_equity']:.2f}",
                f"{m['debt_to_asset_ratio'] * 100:.2f}",
                f"{bs['cash']:.2f}",
                f"{bs['accounts_receivable']:.2f}",
                f"{bs['inventory']:.2f}",
                f"{bs['accounts_payable']:.2f}",
                f"{cf['cfo']:.2f}",
                f"{cf['cfi']:.2f}",
                f"{cf['cff']:.2f}",
                f"{cf['fcf']:.2f}",
                f"{m['cash_to_net_income']:.4f}",
                f"{m['roe_annualized'] * 100:.2f}",
                f"{m['asset_turnover_annualized']:.4f}",
                f"{m['equity_multiplier']:.4f}",
                f"{m['dso']:.2f}",
                f"{m['dio']:.2f}",
                f"{m['dpo']:.2f}",
                f"{m['ccc']:.2f}",
            ])
    return buf.getvalue().encode("utf-8")


def render_layout_wireframe_svg() -> bytes:
    """Generate deterministic visual layout & design-token wireframe SVG for 02_inputs/."""
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 860" width="1200" height="860">
  <style>
    text { font-family: "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "WenQuanYi Micro Hei", sans-serif; }
    .h1 { font-size: 18px; font-weight: 700; fill: #0F2942; }
    .h2 { font-size: 13px; font-weight: 700; fill: #0F2942; }
    .sub { font-size: 11px; fill: #526074; }
    .tag { font-size: 10.5px; font-weight: 700; fill: #1D5B9B; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; fill: #334155; }
  </style>
  <rect width="1200" height="860" fill="#F4F6FA" />
  <rect x="20" y="16" width="1160" height="44" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="36" y="42" class="h1">明账通 LedgerLens CFO — 视觉架构线框图与设计令牌参考稿（#01902）</text>
  <text x="1164" y="42" text-anchor="end" class="sub">桌面 ≥1280px 双栏 · 平板 768–1279px 单栏 · 移动 &lt;768px 2列KPI+横滑表图</text>

  <!-- Zone 1: Topbar + Reconciliation Strip -->
  <rect x="20" y="72" width="1160" height="54" rx="8" fill="#FFFFFF" stroke="#1D5B9B" stroke-width="1.5" />
  <text x="36" y="96" class="h2">Zone 1 · 顶部审计级导航控制栏（REQ-01 / REQ-03 / REQ-15 / REQ-16）</text>
  <text x="36" y="114" class="sub">左侧：品牌标识 + 恒川精工集团（SYN-01902） ｜ 右侧：单季/累计YTD/年度切换器 · 期间下拉 · 导出三表CSV · 导出体检摘要</text>
  <rect x="20" y="128" width="1160" height="28" rx="4" fill="#0F2942" />
  <text x="36" y="146" font-size="11" font-weight="700" fill="#6EE7B7">✓ 三表严格勾稽平衡（REQ-02）</text>
  <text x="235" y="146" font-size="11" fill="#E2E8F0">资产≡负债+权益差额 ≤0.01万 ｜ 期末现金≡期初+三流差额 ≤0.01万 ｜ 未分配利润结转差额 ≤0.01万 ｜ 杜邦ROE误差 ≤0.0001</text>

  <!-- Zone 2: Turning Points Alerts -->
  <rect x="20" y="168" width="572" height="52" rx="8" fill="#FEF2F2" stroke="#FECACA" />
  <text x="36" y="190" class="h2" fill="#B42318">Zone 2A · 2024Q3 应收账款周转放缓预警（REQ-11）</text>
  <text x="36" y="208" class="sub">DSO 跃升至 ~89.2 天 · 净现比跌破警戒线 · 点击一键下钻至 2024Q3 &amp; DSO 趋势</text>
  <rect x="608" y="168" width="572" height="52" rx="8" fill="#ECFDF5" stroke="#A7F3D0" />
  <text x="624" y="190" class="h2" fill="#0A785B">Zone 2B · 2025Q1 综合毛利率修复拐点（REQ-11）</text>
  <text x="624" y="208" class="sub">毛利率环比修复 +3.95pp · 点击一键下钻至 2025Q1 &amp; 毛利率趋势</text>

  <!-- Zone 3: 6 KPI Cards -->
  <g>
    <rect x="20" y="232" width="184" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="32" y="254" class="tag">KPI 1 · 营业收入</text>
    <text x="32" y="274" class="sub">主值(万元) + 同环比</text>
    <text x="32" y="292" class="sub">+ 12Q 迷你折线 SVG</text>

    <rect x="215" y="232" width="184" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="227" y="254" class="tag">KPI 2 · 归母净利润</text>
    <text x="227" y="274" class="sub">主值(万元) + 同环比</text>
    <text x="227" y="292" class="sub">+ 12Q 迷你折线 SVG</text>

    <rect x="410" y="232" width="184" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="422" y="254" class="tag">KPI 3 · 综合毛利率</text>
    <text x="422" y="274" class="sub">主值(%) + pp 变动</text>
    <text x="422" y="292" class="sub">+ 12Q 迷你折线 SVG</text>

    <rect x="605" y="232" width="184" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="617" y="254" class="tag">KPI 4 · 年化 ROE</text>
    <text x="617" y="274" class="sub">主值(%) + pp 变动</text>
    <text x="617" y="292" class="sub">+ 12Q 迷你折线 SVG</text>

    <rect x="800" y="232" width="184" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="812" y="254" class="tag">KPI 5 · 自由现金流</text>
    <text x="812" y="274" class="sub">主值(万元) + 同环比</text>
    <text x="812" y="292" class="sub">+ 12Q 迷你折线 SVG</text>

    <rect x="995" y="232" width="185" height="72" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
    <text x="1007" y="254" class="tag">KPI 6 · CCC 周期</text>
    <text x="1007" y="274" class="sub">主值(天·越短越优)</text>
    <text x="1007" y="292" class="sub">+ 12Q 迷你折线 SVG</text>
  </g>

  <!-- Zone 4 Row 1: Statements + Waterfall -->
  <rect x="20" y="316" width="632" height="178" rx="10" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="36" y="340" class="h2">模块 1 · 三大核心财务报表联动树形表（REQ-05 / REQ-06）</text>
  <text x="36" y="358" class="sub">IS / BS / CFS 切换 · 关键字实时过滤 · 分组折叠/展开 · tabular-nums 等宽右对齐</text>
  <rect x="36" y="370" width="600" height="76" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="50" y="394" class="mono">财务科目(万元)        本期        对比期       同比YoY     环比QoQ     占比%</text>
  <line x1="44" y1="404" x2="628" y2="404" stroke="#CBD5E1" />
  <text x="50" y="424" class="sub">悬停/键盘聚焦任意科目单元格 → 浮层气泡 + 底部公式溯源条实时显示公式、代入计算与跨表勾稽</text>
  <rect x="36" y="454" width="600" height="28" rx="4" fill="#EFF6FF" stroke="#BFDBFE" />
  <text x="48" y="472" class="tag">固定公式溯源条：公式 ｜ 当期代入计算 ｜ 跨表勾稽路径</text>

  <rect x="668" y="316" width="512" height="178" rx="10" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="684" y="340" class="h2">模块 2 · 净利润变动归因 SVG 瀑布图（REQ-07）</text>
  <text x="684" y="358" class="sub">YoY / QoQ 基准切换 · 严格满足 Σ7项因子 ≡ Δ净利润（误差 ≤0.01万）</text>
  <rect x="684" y="370" width="480" height="76" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="700" y="404" class="sub">基准净利 → 营收 → 成本 → 研发 → 销售 → 管理 → 财务/其他 → 税负 → 本期净利</text>
  <text x="700" y="426" class="sub">零轴基线 · 阶梯虚线连接 · 绿增红减 · 点击柱体高亮锁定</text>
  <rect x="684" y="454" width="480" height="28" rx="4" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="696" y="472" class="sub">Top 正/负驱动因子摘要卡 + 闭合校验 PASS 脚注</text>

  <!-- Zone 4 Row 2: DuPont + Cash Flow -->
  <rect x="20" y="506" width="632" height="170" rx="10" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="36" y="530" class="h2">模块 3 · 交互式杜邦分析树 + 12 季度趋势联动（REQ-08 / REQ-09）</text>
  <text x="36" y="548" class="sub">1→3→6 三级拓扑树（ROE = 净利率 × 总资产周转率 × 权益乘数）+ 恒等式误差 ≤1e-4</text>
  <rect x="36" y="560" width="600" height="54" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="336" y="591" text-anchor="middle" class="sub">[年化ROE] → [销售净利率] × [总资产周转率] × [权益乘数] → [毛利率 / 费用率 / DSO / DIO / 负债率 / 流动比率]</text>
  <rect x="36" y="622" width="600" height="42" rx="6" fill="#EFF6FF" stroke="#BFDBFE" />
  <text x="48" y="647" class="tag">点击任意节点 → 同步刷新 2023Q1–2025Q4 历史趋势折线 SVG + 「定位至报表科目 ↗」高亮跳转</text>

  <rect x="668" y="506" width="512" height="170" rx="10" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="684" y="530" class="h2">模块 4 · 现金流质量与 FCF 双轴 SVG 图（REQ-10）</text>
  <text x="684" y="548" class="sub">左轴 CFO/FCF 分组柱（万元）· 右轴净现比折线（倍）· 双轴共零基线</text>
  <rect x="684" y="560" width="480" height="62" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="700" y="586" class="sub">12 季度 / 3 财年切换 · 1.0x 现金质量健康线 · 2024Q3 异常红圈标记</text>
  <text x="700" y="608" class="sub">点击柱体或折线点联动切换全局期间</text>
  <rect x="684" y="630" width="480" height="34" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="696" y="651" class="sub">当期 CFO / FCF / 净现比统计条 + 12 季度现金质量审计洞察</text>

  <!-- Zone 5: Stress Testing Workbench -->
  <rect x="20" y="688" width="1160" height="114" rx="10" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="36" y="712" class="h2">模块 5 · 营运资金（CCC）与原材料成本压力测试台（REQ-12 / REQ-13 / REQ-14 / REQ-17）</text>
  <rect x="36" y="724" width="460" height="64" rx="6" fill="#F8FAFC" stroke="#E2E8F0" />
  <text x="50" y="746" class="sub">4 组双向滑块+直输（带非对称 0 点标尺与越界钳位保护）：</text>
  <text x="50" y="766" class="mono">ΔDSO[-25,+35] · ΔDIO[-25,+35] · ΔDPO[-20,+25] · 原料成本[-10%,+10%]</text>
  <rect x="512" y="724" width="652" height="64" rx="6" fill="#FEF2F2" stroke="#FECACA" />
  <text x="526" y="746" class="h2" fill="#B42318">实时推演区：60% 资产负债率红线 + 20,000万安全现金底线 + 3 预设情景</text>
  <text x="526" y="766" class="sub">6 项实时推演 KPI（CCC/营运资金现金/FCF/毛利率/净利/模拟现金）+ 基准 vs 模拟对比 SVG 条形图</text>

  <!-- Design Tokens Bar -->
  <rect x="20" y="814" width="1160" height="34" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
  <text x="36" y="835" class="h2">设计令牌 (WCAG AA ≥4.5:1)：</text>
  <rect x="228" y="823" width="14" height="14" rx="3" fill="#0F2942" /><text x="247" y="835" class="mono">主色 #0F2942</text>
  <rect x="362" y="823" width="14" height="14" rx="3" fill="#1D5B9B" /><text x="381" y="835" class="mono">分析蓝 #1D5B9B</text>
  <rect x="506" y="823" width="14" height="14" rx="3" fill="#0A785B" /><text x="525" y="835" class="mono">正向绿 #0A785B</text>
  <rect x="650" y="823" width="14" height="14" rx="3" fill="#C83E3B" /><text x="669" y="835" class="mono">风险红 #C83E3B</text>
  <rect x="794" y="823" width="14" height="14" rx="3" fill="#B45309" /><text x="813" y="835" class="mono">警示琥珀 #B45309</text>
  <rect x="954" y="823" width="14" height="14" rx="3" fill="#F4F6FA" stroke="#CBD5E1" /><text x="973" y="835" class="mono">纸白底 #F4F6FA</text>
</svg>
"""
    return svg.encode("utf-8")


def build_artifacts() -> dict[str, bytes]:
    dataset = generate_dataset()
    rules = build_accounting_rules()
    statements_bytes = (json.dumps(dataset, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    rules_bytes = (json.dumps(rules, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    csv_bytes = render_csv(dataset)
    wireframe_bytes = render_layout_wireframe_svg()
    checksums = {
        "seed": SEED,
        "files": {
            "statements_12q.json": sha256_bytes(statements_bytes),
            "statements_summary.csv": sha256_bytes(csv_bytes),
            "accounting_rules.json": sha256_bytes(rules_bytes),
            "layout_wireframe.svg": sha256_bytes(wireframe_bytes),
        },
    }
    checksums_bytes = (json.dumps(checksums, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return {
        "statements_12q.json": statements_bytes,
        "statements_summary.csv": csv_bytes,
        "accounting_rules.json": rules_bytes,
        "layout_wireframe.svg": wireframe_bytes,
        "checksums.json": checksums_bytes,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Deterministic financial model generator & verifier (seed=1902)")
    parser.add_argument("--verify", action="store_true", help="Verify deterministic regeneration and SHA-256 checksums")
    args = parser.parse_args()

    artifacts = build_artifacts()

    if args.verify:
        errors: list[str] = []
        results: list[dict[str, Any]] = []
        for name, expected_bytes in artifacts.items():
            disk_path = SCRIPT_DIR / name
            expected_sha = sha256_bytes(expected_bytes)
            if not disk_path.exists():
                errors.append(f"MISSING: 02_inputs/{name}")
                continue
            actual_bytes = disk_path.read_bytes()
            actual_sha = sha256_bytes(actual_bytes)
            ok = actual_sha == expected_sha
            results.append({
                "file": f"02_inputs/{name}",
                "sha256": actual_sha,
                "bytes": len(actual_bytes),
                "match": ok,
            })
            if not ok:
                errors.append(f"SHA256_MISMATCH: 02_inputs/{name} expected={expected_sha} actual={actual_sha}")

        # Verify synced copies in 03_reference_solution/data/
        for sync_name in ("statements_12q.json", "accounting_rules.json"):
            sync_path = REF_DATA_DIR / sync_name
            expected_sha = sha256_bytes(artifacts[sync_name])
            if not sync_path.exists():
                errors.append(f"MISSING: 03_reference_solution/data/{sync_name}")
                continue
            actual_bytes = sync_path.read_bytes()
            actual_sha = sha256_bytes(actual_bytes)
            ok = actual_sha == expected_sha
            results.append({
                "file": f"03_reference_solution/data/{sync_name}",
                "sha256": actual_sha,
                "bytes": len(actual_bytes),
                "match": ok,
            })
            if not ok:
                errors.append(f"SYNC_MISMATCH: 03_reference_solution/data/{sync_name}")

        summary = {
            "status": "PASS" if not errors else "FAIL",
            "seed": SEED,
            "verified_files": results,
            "errors": errors,
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0 if not errors else 1

    SCRIPT_DIR.mkdir(parents=True, exist_ok=True)
    REF_DATA_DIR.mkdir(parents=True, exist_ok=True)
    for name, content in artifacts.items():
        (SCRIPT_DIR / name).write_bytes(content)
    for sync_name in ("statements_12q.json", "accounting_rules.json"):
        (REF_DATA_DIR / sync_name).write_bytes(artifacts[sync_name])

    print(json.dumps({
        "status": "GENERATED",
        "seed": SEED,
        "outputs": {k: sha256_bytes(v) for k, v in artifacts.items()},
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
