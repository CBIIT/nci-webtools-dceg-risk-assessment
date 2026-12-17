"""Write a short Markdown summary of a test run.

Reads the JUnit file and the coverage file a test run wrote and prints a summary
for the GitHub Actions run page (the workflow appends it to GITHUB_STEP_SUMMARY).

    python test_summary.py "<title>" <junit.xml> <coverage file>

The coverage file is either the XML report from pytest-cov (backend) or the
coverage-summary.json from the browser tests (front end).
"""
import json
import pathlib
import sys
import xml.etree.ElementTree as ET


def tests_section(junit_path):
    if not junit_path.exists():
        return ["No test results were written; see the job log."]
    root = ET.parse(junit_path).getroot()
    suites = [root] if root.tag == "testsuite" else root.findall("testsuite")
    total = sum(int(suite.get("tests", 0)) for suite in suites)
    failed = sum(int(suite.get("failures", 0)) + int(suite.get("errors", 0)) for suite in suites)
    skipped = sum(int(suite.get("skipped", 0)) for suite in suites)
    seconds = sum(float(suite.get("time", 0)) for suite in suites)
    lines = [
        "| Tests | Passed | Failed | Skipped | Time |",
        "|---|---|---|---|---|",
        f"| {total} | {total - failed - skipped} | {failed} | {skipped} | {seconds:.1f} s |",
    ]
    failures = [
        f"- `{case.get('classname')}::{case.get('name')}`"
        for case in root.iter("testcase")
        if case.find("failure") is not None or case.find("error") is not None
    ]
    if failures:
        shown = failures[:20]
        lines += ["", "**Failed tests**", *shown]
        if len(failures) > len(shown):
            lines.append(f"- and {len(failures) - len(shown)} more; see the job log")
    return lines


def coverage_section(coverage_path):
    if not coverage_path.exists():
        return ["No coverage report was written; see the job log."]
    if coverage_path.suffix == ".json":
        return browser_coverage(json.loads(coverage_path.read_text()))
    return python_coverage(ET.parse(coverage_path).getroot())


def python_coverage(root):
    def rate(element, attribute):
        return f"{float(element.get(attribute, 0)) * 100:.1f}%"

    lines = ["| File | Lines | Branches |", "|---|---|---|"]
    for file in sorted(root.iter("class"), key=lambda item: item.get("filename")):
        lines.append(f"| `{file.get('filename')}` | {rate(file, 'line-rate')} | {rate(file, 'branch-rate')} |")
    lines.append(f"| **All files** | **{rate(root, 'line-rate')}** | **{rate(root, 'branch-rate')}** |")
    return lines


def browser_coverage(summary):
    measures = ["statements", "branches", "functions", "lines"]

    def row(name, entry, bold=""):
        cells = " | ".join(f"{bold}{entry[measure]['pct']:.1f}%{bold}" for measure in measures)
        return f"| {name} | {cells} |"

    lines = ["| File | Statements | Branches | Functions | Lines |", "|---|---|---|---|---|"]
    for name in sorted(key for key in summary if key != "total"):
        # Keys start with the server's host and port; show the path only
        lines.append(row(f"`{name.split('/', 1)[-1]}`", summary[name]))
    lines.append(row("**All files**", summary["total"], bold="**"))
    return lines


def main():
    title, junit_path, coverage_path = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    print(f"## {title}\n")
    print("\n".join(tests_section(junit_path)))
    print("\n### Coverage\n")
    print("\n".join(coverage_section(coverage_path)))


if __name__ == "__main__":
    main()
