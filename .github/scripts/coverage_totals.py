"""Add up the line coverage of every app into one figure for the repository.

Reads the reports the test jobs uploaded, one folder per artifact:

    <folder>/<app>-backend-reports/coverage.xml               (pytest-cov)
    <folder>/<app>-frontend-reports/e2e-coverage/lcov.info    (browser tests)

    python coverage_totals.py <folder> <measured-at> <app> [<app> ...]

Prints a Markdown summary and, when run in GitHub Actions, sets the job outputs
covered-lines, total-lines and measured-at. A missing report is an error, so a
partial total is never published. A browser report with no lines in it is an error
for the same reason.

The scripts in rat-commons are loaded by every app, so each of their lines is
counted once and is covered when any app's tests run it.
"""
import os
import pathlib
import sys
import xml.etree.ElementTree as ET


def python_lines(report):
    root = ET.parse(report).getroot()
    return int(root.get("lines-covered")), int(root.get("lines-valid"))


def javascript_lines(report, app, hits):
    """Add the lines of one lcov file to hits: {(owner, file): {line: times run}}.

    Returns the number of line entries read, so that an empty report can be refused.
    """
    current = None
    entries = 0
    for raw in report.read_text().splitlines():
        if raw.startswith("SF:"):
            # The path starts with the test server's address, which differs per app
            name = raw[3:].split("/", 1)[1]
            owner = "shared" if name.startswith("rat-commons/") else app
            current = hits.setdefault((owner, name), {})
        elif raw.startswith("DA:") and current is not None:
            line, count = raw[3:].split(",")[:2]
            current[int(line)] = current.get(int(line), 0) + int(count)
            entries += 1
    return entries


def main(folder, measured_at, apps):
    rows = []
    hits = {}
    for app in apps:
        backend = folder / f"{app}-backend-reports" / "coverage.xml"
        frontend = folder / f"{app}-frontend-reports" / "e2e-coverage" / "lcov.info"
        for report in (backend, frontend):
            if not report.exists():
                sys.exit(f"Missing coverage report: {report}")
        covered, total = python_lines(backend)
        rows.append((f"{app} Python", covered, total))
        if javascript_lines(frontend, app, hits) == 0:
            sys.exit(f"No lines in coverage report: {frontend}")

    for (owner, name), lines in sorted(hits.items()):
        label = name if owner == "shared" else f"{owner} {name}"
        rows.append((label, sum(1 for count in lines.values() if count > 0), len(lines)))

    covered = sum(row[1] for row in rows)
    total = sum(row[2] for row in rows)
    if total <= 0 or covered > total:
        sys.exit(f"Invalid line counts: {covered} of {total}")

    print("## Line coverage for the repository\n")
    print("| Part | Covered lines | Lines | Coverage |")
    print("|---|---|---|---|")
    for label, part_covered, part_total in rows:
        print(f"| {label} | {part_covered} | {part_total} | {100 * part_covered / part_total:.1f}% |")
    print(f"| **Total** | **{covered}** | **{total}** | **{100 * covered / total:.1f}%** |")

    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a") as handle:
            handle.write(f"covered-lines={covered}\ntotal-lines={total}\nmeasured-at={measured_at}\n")


if __name__ == "__main__":
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    main(pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3:])
