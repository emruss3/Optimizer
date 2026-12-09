#!/usr/bin/env python3
"""Check actual recalculated XLSX and browser PDF files, not download events.

Recalculate a copy of the XLSX with Excel or LibreOffice first. The original
file retains formula controls. Use one pair per selected option.
"""
import argparse
import math
import re
import subprocess

from openpyxl import load_workbook


def check(workbook, report, revision, pages):
    wb = load_workbook(workbook, data_only=True)
    pdf = subprocess.check_output(["pdftotext", "-layout", str(report), "-"], text=True)
    sections = [p for p in pdf.split("\f") if p.strip()]
    if len(sections) != pages:
        raise ValueError(f"Expected {pages} nonblank PDF pages, got {len(sections)}")
    if revision not in sections[0]:
        raise ValueError("PDF cover did not identify the requested revision")
    summary = wb["01 Deal Summary"]
    identifiers = " ".join(str(cell.value) for row in summary.iter_rows(max_row=5) for cell in row if cell.value)
    receipt = re.search(r"Pricing\s+([a-f0-9]{8})", identifiers)
    if not receipt or receipt[1] not in sections[0] or revision not in identifiers:
        raise ValueError("Workbook and PDF do not share the revision and pricing receipt")

    rental = "12 Checks" in wb.sheetnames
    tab = wb["12 Checks" if rental else "12 Tie-Out"]
    status_col = 6 if rental else 4
    failed = [row for row in tab.values if row[status_col] in {"FAIL", "CHECK"} or str(row[status_col]).startswith("#")]
    if failed:
        raise ValueError(f"Workbook tie-out failures: {failed}")
    metrics = {}
    for row in tab.values:
        label, actual, expected, status = (row[2], row[3], row[4], row[6]) if rental else (row[0], row[2], row[1], row[4])
        if label and status in {"PASS", "TIE"} and isinstance(actual, (int, float)) and isinstance(expected, (int, float)) and math.isfinite(actual):
            metrics[label] = actual
    cost_key = "Total development cost" if rental else "Total cost before selling costs"
    irr_key = "Levered IRR, before promote" if rental else "Levered IRR"
    if cost_key not in metrics or irr_key not in metrics:
        raise ValueError("A usable recalculated cost and IRR did not pass the workbook checks")
    cost, irr = metrics[cost_key], metrics[irr_key]
    formatted_costs = [f"${cost:,.0f}", f"${cost/1e6:,.2f}M", f"${cost/1e6:,.2f} million"]
    report_text = " ".join(sections[1].replace("−", "-").split())
    if not any(x in report_text for x in formatted_costs) or f"{irr:.1%}" not in report_text:
        raise ValueError(f"PDF overview does not match workbook cost {cost:,.2f} or IRR {irr:.3%}")
    return receipt[1], cost, irr


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("workbook")
    p.add_argument("report")
    p.add_argument("--revision", required=True)
    p.add_argument("--pages", required=True, type=int)
    a = p.parse_args()
    receipt, cost, irr = check(a.workbook, a.report, a.revision, a.pages)
    print(f"{a.revision} · Pricing {receipt} · {a.pages} pages · ${cost:,.2f} · IRR {irr:.2%}")
