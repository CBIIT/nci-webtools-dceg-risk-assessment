"""Write a short Markdown summary of a backend test run.

Reads the JUnit and coverage XML files that pytest wrote and prints a summary
for the GitHub Actions run page (the workflow appends it to GITHUB_STEP_SUMMARY).

    python backend_test_summary.py <app name> <junit.xml> <coverage.xml>
"""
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
    root = ET.parse(coverage_path).getroot()
    lines = ["| File | Lines | Branches |", "|---|---|---|"]
    for file in sorted(root.iter("class"), key=lambda item: item.get("filename")):
        lines.append(f"| `{file.get('filename')}` | {percent(file, 'line-rate')} | {percent(file, 'branch-rate')} |")
    lines.append(f"| **All files** | **{percent(root, 'line-rate')}** | **{percent(root, 'branch-rate')}** |")
    return lines


def percent(element, attribute):
    return f"{float(element.get(attribute, 0)) * 100:.1f}%"


def main():
    app, junit_path, coverage_path = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    print(f"## {app} backend\n")
    print("\n".join(tests_section(junit_path)))
    print("\n### Coverage\n")
    print("\n".join(coverage_section(coverage_path)))


if __name__ == "__main__":
    main()
