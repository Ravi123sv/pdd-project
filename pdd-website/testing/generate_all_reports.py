import glob
import html
import os
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone


def parse_junit_files(report_dir: str):
    suites = []
    for path in sorted(glob.glob(os.path.join(report_dir, "*-junit.xml"))):
        try:
            tree = ET.parse(path)
            root = tree.getroot()
        except Exception as exc:
            suites.append({
                "file": os.path.basename(path),
                "tests": 0,
                "failures": 1,
                "errors": 0,
                "skipped": 0,
                "cases": [{"name": "XML Parse", "classname": os.path.basename(path), "status": "FAILED", "time": "0", "detail": str(exc)}],
            })
            continue

        cases = []
        total_tests = 0
        total_failures = 0
        total_errors = 0
        total_skipped = 0

        for tc in root.iter("testcase"):
            total_tests += 1
            failure = tc.find("failure")
            error = tc.find("error")
            skipped = tc.find("skipped")
            if failure is not None:
                status = "FAILED"
                total_failures += 1
                detail = (failure.get("message") or failure.text or "").strip()
            elif error is not None:
                status = "ERROR"
                total_errors += 1
                detail = (error.get("message") or error.text or "").strip()
            elif skipped is not None:
                status = "SKIPPED"
                total_skipped += 1
                detail = (skipped.get("message") or "").strip()
            else:
                status = "PASSED"
                detail = ""
            cases.append({
                "name": tc.get("name", ""),
                "classname": tc.get("classname", ""),
                "status": status,
                "time": tc.get("time", "0"),
                "detail": detail,
            })

        suites.append({
            "file": os.path.basename(path),
            "tests": total_tests,
            "failures": total_failures,
            "errors": total_errors,
            "skipped": total_skipped,
            "cases": cases,
        })
    return suites


def main():
    report_dir = sys.argv[1] if len(sys.argv) > 1 else "test-case-reports"
    os.makedirs(report_dir, exist_ok=True)
    suites = parse_junit_files(report_dir)
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    grand_tests = sum(s["tests"] for s in suites)
    grand_failures = sum(s["failures"] + s["errors"] for s in suites)
    grand_skipped = sum(s["skipped"] for s in suites)
    grand_passed = grand_tests - grand_failures - grand_skipped

    md_lines = [
        "# NeuroSignal — All Test Cases Execution Report",
        "",
        f"- **Generated:** {now_str}",
        f"- **JUnit Test Cases Executed:** {grand_tests}",
        f"- **Passed:** {grand_passed}",
        f"- **Failed / Errors:** {grand_failures}",
        f"- **Skipped:** {grand_skipped}",
        "",
        "## Live Test Suite Summary",
        "",
        "| Suite XML | Total | Passed | Failed/Errors | Skipped |",
        "| :--- | ---: | ---: | ---: | ---: |",
    ]
    for s in suites:
        passed = s["tests"] - s["failures"] - s["errors"] - s["skipped"]
        md_lines.append(f"| `{s['file']}` | {s['tests']} | {passed} | {s['failures'] + s['errors']} | {s['skipped']} |")

    md_lines.append("")
    md_lines.append("## Detailed Test Case Results")
    md_lines.append("")
    for s in suites:
        md_lines.append(f"### {s['file']}")
        md_lines.append("")
        md_lines.append("| Test Case | Class / Module | Status | Duration (s) |")
        md_lines.append("| :--- | :--- | :--- | ---: |")
        for c in s["cases"]:
            md_lines.append(f"| `{c['name']}` | `{c['classname']}` | **{c['status']}** | {c['time']} |")
        md_lines.append("")

    txt_files = sorted(glob.glob(os.path.join(report_dir, "*.txt")))
    if txt_files:
        md_lines.append("## Additional Console Logs Included in Artifact")
        md_lines.append("")
        for tf in txt_files:
            md_lines.append(f"- `{os.path.basename(tf)}`")

    md_path = os.path.join(report_dir, "ALL_TEST_CASES_REPORT.md")
    with open(md_path, "w", encoding="utf-8") as f:
        f.write("\n".join(md_lines) + "\n")

    rows_html = []
    for s in suites:
        for c in s["cases"]:
            color = "#10b981" if c["status"] == "PASSED" else ("#f59e0b" if c["status"] == "SKIPPED" else "#ef4444")
            rows_html.append(
                f"<tr><td>{html.escape(s['file'])}</td><td><code>{html.escape(c['name'])}</code></td>"
                f"<td>{html.escape(c['classname'])}</td><td style='color:{color};font-weight:700'>{html.escape(c['status'])}</td>"
                f"<td>{html.escape(c['time'])}s</td></tr>"
            )

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NeuroSignal — All Test Cases Report</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 32px; }}
    .wrap {{ max-width: 1100px; margin: 0 auto; }}
    .cards {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 24px 0; }}
    .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 20px; text-align: center; }}
    .card small {{ color: #94a3b8; text-transform: uppercase; letter-spacing: .08em; }}
    .card strong {{ display: block; font-size: 30px; margin-top: 8px; }}
    table {{ width: 100%; border-collapse: collapse; background: #1e293b; border-radius: 12px; overflow: hidden; }}
    th, td {{ padding: 12px 14px; border-bottom: 1px solid #334155; text-align: left; font-size: 13px; }}
    th {{ background: #334155; color: #cbd5e1; text-transform: uppercase; font-size: 11px; letter-spacing: .08em; }}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>NeuroSignal — All Test Cases Report</h1>
    <p style="color:#94a3b8;">Generated {html.escape(now_str)}</p>
    <div class="cards">
      <div class="card"><small>Total Cases</small><strong>{grand_tests}</strong></div>
      <div class="card"><small>Passed</small><strong style="color:#10b981;">{grand_passed}</strong></div>
      <div class="card"><small>Failed / Errors</small><strong style="color:#ef4444;">{grand_failures}</strong></div>
      <div class="card"><small>Skipped</small><strong style="color:#f59e0b;">{grand_skipped}</strong></div>
    </div>
    <table>
      <thead><tr><th>Suite</th><th>Test Case</th><th>Module</th><th>Status</th><th>Time</th></tr></thead>
      <tbody>{''.join(rows_html)}</tbody>
    </table>
  </div>
</body>
</html>
"""
    html_path = os.path.join(report_dir, "ALL_TEST_CASES_REPORT.html")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_doc)

    print(f"Generated consolidated reports: {md_path}, {html_path} ({grand_passed}/{grand_tests} passed)")


if __name__ == "__main__":
    main()
