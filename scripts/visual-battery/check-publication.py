#!/usr/bin/env python3
"""Check actual recalculated XLSX and browser PDF files, not download events.

Recalculate a copy of the XLSX with Excel or LibreOffice first. The original
file retains formula controls. Use one pair per selected option.
"""
import argparse
import math
import re
import subprocess
from decimal import Decimal
from xml.etree import ElementTree
from zipfile import ZipFile

from openpyxl import load_workbook


DRAWING_TEXT = "{http://schemas.openxmlformats.org/drawingml/2006/main}t"
IC_SNAPSHOT = "DEAL SNAPSHOT FOR IC"


def pptx_text(deck, pages):
    with ZipFile(deck) as pptx:
        corrupt = pptx.testzip()
        if corrupt:
            raise ValueError(f"Corrupt PPTX entry: {corrupt}")
        slides = [name for name in pptx.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)]
        if len(slides) != pages:
            raise ValueError(f"Expected {pages} PPTX slides, got {len(slides)}")
        return [
            [n.text for n in ElementTree.fromstring(pptx.read(f"ppt/slides/slide{i}.xml")).iter(DRAWING_TEXT) if n.text]
            for i in range(1, pages + 1)
        ]


def displayed_dollars(value):
    match = re.fullmatch(r"\$([\d,.]+)([KM]?)", value.removeprefix('(').removesuffix(')'))
    if not match:
        raise ValueError(f"Expected a dollar amount on the exported slide, got {value!r}")
    number, suffix = match.groups()
    scale = {"": 1, "K": 1000, "M": 1000000}[suffix]
    number = Decimal(number.replace(",", ""))
    return (-number if value.startswith("(") else number) * scale, Decimal(10) ** number.as_tuple().exponent * scale / 2


def check_ic_rental(sections, slides, metrics, cost, irr, units):
    """The internal rental memo has a different, fixed KPI layout from the LP OM."""
    def one(pages, predicate, heading):
        matches = [page for page in pages if predicate(page)]
        if len(matches) != 1:
            raise ValueError(f"Expected exactly one internal memo exhibit for {heading}")
        return matches[0]

    pdf_snapshot = one(sections, lambda page: page.lstrip().startswith(IC_SNAPSHOT), IC_SNAPSHOT)
    senior = metrics["Loan repaid at the sale = loan commitment (direct cost × loan-to-cost)"]
    expected = (
        ("TOTAL USES", f"${cost:,.0f}"),
        ("EQUITY", f"${cost - senior:,.0f}"),
        ("SENIOR PEAK", f"${senior:,.0f}"),
        ("YIELD ON COST", f'{metrics["Stabilized NOI (untrended)"] / cost:.2%}'),
        ("DEAL IRR", "—" if irr is None else f"{irr:.1%}"),
    )

    # PDF layout aligns label and value rows in columns rather than pairing them
    # as PPTX does. Read the value at the label's index on the next nonblank row.
    rows = [re.split(r"\s{2,}", line.strip()) for line in pdf_snapshot.replace("−", "-").splitlines() if line.strip()]
    snapshot = one(slides, lambda page: page and page[0] == IC_SNAPSHOT, IC_SNAPSHOT) if slides else None
    for label, value in expected:
        matches = [i for i, row in enumerate(rows) if label in row]
        if len(matches) != 1:
            raise ValueError(f"Expected exactly one internal memo PDF row for {label}")
        idx = matches[0]
        col = rows[idx].index(label)
        pdf_values = rows[idx + 1] if idx + 1 < len(rows) else []
        if col >= len(pdf_values) or pdf_values[col] != value:
            raise ValueError(f"PDF internal memo {label} does not match {value}")
        if snapshot:
            label_index = snapshot.index(label) if label in snapshot else len(snapshot)
            if snapshot[label_index + 1:label_index + 2] != [value]:
                raise ValueError(f"PPTX internal memo {label} does not match {value}")
    if units is not None:
        program = f"{units:,} proposed units"
        if program not in sections[0] or (slides and program not in " ".join(slides[0])):
            raise ValueError("Internal memo program does not have the expected number of units")


def check_pptx(deck, pdf_cover, pdf_last, revision, pages, receipt, rental, metrics, cost, irr, units):
    content = pptx_text(deck, pages)
    cover, overview, last = content[0], content[1], content[-1]
    cover_text = " ".join(cover)
    for stamp in (revision, receipt):
        if stamp not in cover_text or stamp not in pdf_cover:
            raise ValueError(f"PPTX and PDF covers lack the shared stamp {stamp}")
    manifest = next((x for x in last if x.startswith("Media manifest")), None)
    if (manifest or "Media manifest" in pdf_last) and (not manifest or " ".join(manifest.split()) not in " ".join(pdf_last.split())):
        raise ValueError("The published PPTX and PDF do not carry the same media manifest")

    def after(label, count=1, tokens=overview):
        if label not in tokens:
            raise ValueError(f"PPTX is missing {label!r}")
        start = tokens.index(label) + 1
        return tokens[start:start + count]

    def dollars(label, expected, tokens=overview):
        value, precision = displayed_dollars(after(label, tokens=tokens)[0])
        if abs(value - Decimal(str(expected))) > precision:
            raise ValueError(f"PPTX {label} is {value}, does not match {expected} at published precision")

    irr_label = "Deal IRR, before promote" if rental else "Levered deal IRR / LP IRR"
    irr_value = after(irr_label)[0].replace("−", "-").split(" / ")[0]
    if (irr is None and irr_value != "—") or (irr is not None and irr_value != f"{irr:.1%}"):
        raise ValueError(f"PPTX {irr_label} does not match the recalculated IRR")
    unit_label = "Units" if rental else ("Townhomes priced" if "Townhomes priced" in overview else "Homes priced")
    if units is not None:
        expected = f"{units:,}"
        # Rental uses a label/value row. The neighborhood uses a value/label KPI tile.
        units_match = after(unit_label)[0] == expected if rental else (
            unit_label in overview and overview.index(unit_label) > 0 and overview[overview.index(unit_label) - 1] == expected
        )
        if not units_match:
            raise ValueError("PPTX program does not have the expected number of homes")

    if rental:
        dollars("Total budget", cost)
        dollars("Total sources", cost)
        dollars("Stabilized NOI", metrics["Stabilized NOI (untrended)"])
        loan_key = "Loan repaid at the sale = loan commitment (direct cost × loan-to-cost)"
        loan = metrics[loan_key]
        dollars("Senior loan", loan)
        dollars("LP & sponsor equity", cost - loan)
        uses_header = overview.index("USES")
        for parts, total_label, tokens in (
            (("Senior loan", "LP & sponsor equity"), "Total sources", overview[:uses_header]),
            (("Land", "Construction", "Soft costs, fees & reserves"), "Total budget", overview[uses_header:overview.index("BUSINESS PLAN")]),
        ):
            rows = [after(label, 2, tokens) for label in parts]
            total_value, total_share = after(total_label, 2, tokens)
            if sum(displayed_dollars(value)[0] for value, _ in rows) != displayed_dollars(total_value)[0]:
                raise ValueError(f"PPTX displayed dollars do not add to {total_label}")
            if total_share != "100%" or sum(int(share.removesuffix("%")) for _, share in rows) != 100:
                raise ValueError(f"PPTX displayed shares do not add to {total_label}")
    else:
        budget = next(page for page in content if "Development budget" in page)
        sales = next(page for page in content if "Sales assumptions and proceeds" in page)
        dollars("Total development cost", cost, budget)
        dollars("Gross sales at modeled closings", metrics["Sales revenue"], sales)
        dollars("Net sales", metrics["Net sales"], sales)
        dollars("Profit after selling costs", metrics["Profit"])
        if "Total sources" in overview or "Stabilized NOI" in overview:
            raise ValueError("For-sale PPTX uses the rental capital or operating basis")


def check(workbook, report, revision, pages, deck=None, units=None):
    wb = load_workbook(workbook, data_only=True, read_only=True)
    errors = [(ws.title, cell.coordinate, cell.value) for ws in wb for row in ws for cell in row if cell.data_type == "e"]
    if errors:
        raise ValueError(f"Workbook formula errors: {errors[:12]}")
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
    undefined = set()
    for row in tab.values:
        label, actual, expected, status = (row[2], row[3], row[4], row[6]) if rental else (row[0], row[2], row[1], row[4])
        if label and status in {"PASS", "TIE"} and isinstance(actual, (int, float)) and isinstance(expected, (int, float)) and math.isfinite(actual):
            metrics[label] = actual
        elif label and status == "N/A" and actual == expected == "n/a":
            undefined.add(label)
    cost_key = "Total development cost" if rental else "Total cost before selling costs"
    irr_key = "Levered IRR, before promote" if rental else "Levered IRR"
    if cost_key not in metrics or (irr_key not in metrics and irr_key not in undefined):
        raise ValueError("A recalculated cost and an IRR result did not pass the workbook checks")
    cost, irr = metrics[cost_key], metrics.get(irr_key)
    if rental and "Internal investment committee memo" in sections[0]:
        slides = pptx_text(deck, pages) if deck else None
        if slides and not all(stamp in " ".join(slides[0]) for stamp in ("Internal investment committee memo", revision, receipt[1])):
            raise ValueError("Internal memo PPTX cover did not match the PDF and workbook")
        check_ic_rental(sections, slides, metrics, cost, irr, units)
        return receipt[1], cost, irr

    formatted_costs = [f"${cost:,.0f}", f"${cost/1e6:,.2f}M", f"${cost/1e6:,.2f} million"]
    report_text = " ".join(sections[1].replace("−", "-").split())
    cost_text = report_text if rental else " ".join(next(p for p in sections if "Development budget" in p).split())
    irr_label = "Deal IRR, before promote" if rental else "Levered deal IRR / LP IRR"
    expected_irr = "—" if irr is None else f"{irr:.1%}"
    if not any(x in cost_text for x in formatted_costs) or not re.search(re.escape(f"{irr_label} {expected_irr}"), report_text):
        raise ValueError(f"PDF overview does not match workbook cost {cost:,.2f} or IRR {expected_irr}")
    if deck:
        check_pptx(deck, sections[0], sections[-1], revision, pages, receipt[1], rental, metrics, cost, irr, units)
    return receipt[1], cost, irr


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("workbook")
    p.add_argument("report")
    p.add_argument("--revision", required=True)
    p.add_argument("--pages", required=True, type=int)
    p.add_argument("--pptx", help="Download from the same option and case as the workbook and PDF")
    p.add_argument("--units", type=int, help="Expected homes on the downloaded PPTX")
    a = p.parse_args()
    receipt, cost, irr = check(a.workbook, a.report, a.revision, a.pages, a.pptx, a.units)
    print(f"{a.revision} · Pricing {receipt} · {a.pages} pages · ${cost:,.2f} · IRR " + ("undefined" if irr is None else f"{irr:.2%}"))
