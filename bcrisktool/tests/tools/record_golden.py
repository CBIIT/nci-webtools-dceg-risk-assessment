"""Record reference results for the BCRAT calculation from a running site.

Sends a fixed, seeded set of made-up forms to <base-url>/calculate and saves each
form with the response it got. tests/unit/test_golden.py replays the saved forms
against the local code and expects the same answers, so a change to the model or
its constants that alters any result is caught.

Run from the bcrisktool folder (standard library only):

    python tests/tools/record_golden.py
    python tests/tools/record_golden.py --base-url https://bcrisktool-qa.cancer.gov

Re-record only when a change to the results is intended and has been reviewed;
the diff of the fixture then shows exactly which answers moved.
"""
import argparse
import datetime
import json
import pathlib
import random
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE_URL = "https://bcrisktool.cancer.gov"
DEFAULT_OUTPUT = pathlib.Path(__file__).resolve().parents[1] / "fixtures" / "golden_calculate.json"
SEED = 12183
CASES = 300

# Every value the form can send (client/index.html)
RACES = (
    [("White", None), ("Black", None), ("Other", None)]
    + [("Hispanic", sub) for sub in ("US Hispanic", "Foreign Hispanic")]
    + [("Asian", sub) for sub in ("Chinese", "Japanese", "Filipino", "Hawaiian", "Islander", "Asian")]
)
AGE_PERIOD = ["2", "1", "0"]
CHILDBIRTH_AGE = ["98", "0", "1", "2", "3"]
RELATIVES = ["0", "1", "2"]
BIOPSY = ["1", "0", "99"]
BIOPSY_RESULT = ["1", "2"]
BIOPSY_AH = ["1.82", ".93", "1.0"]
# Both ends of the allowed range, and the ages where the 5-year window meets the cap at 90
EDGE_AGES = [35, 36, 84, 85]


def build_cases(count=CASES, seed=SEED):
    """The same list every time: each race in turn, everything else seeded."""
    rng = random.Random(seed)
    cases = []
    for index in range(count):
        race, sub_race = RACES[index % len(RACES)]
        # The first passes through the races use the edge ages; the rest are random
        edge = index // len(RACES)
        age = EDGE_AGES[edge] if edge < len(EDGE_AGES) else rng.randint(35, 85)
        form = {"race": race}
        if sub_race:
            form["sub_race"] = sub_race
        form.update(
            age=str(age),
            age_period=rng.choice(AGE_PERIOD),
            childbirth_age=rng.choice(CHILDBIRTH_AGE),
            relatives=rng.choice(RELATIVES),
            # Half the cases have had a biopsy, since that opens two more questions
            biopsy=rng.choice(["1", "1", "0", "99"]),
        )
        if form["biopsy"] == "1":
            form["biopsy_result"] = rng.choice(BIOPSY_RESULT)
            form["biopsy_ah"] = rng.choice(BIOPSY_AH)
        cases.append(form)
    check_every_value_is_used(cases)
    return cases


def check_every_value_is_used(cases):
    wanted = {
        "race": {race for race, _ in RACES},
        "sub_race": {sub for _, sub in RACES if sub},
        "age": {str(age) for age in EDGE_AGES},
        "age_period": set(AGE_PERIOD),
        "childbirth_age": set(CHILDBIRTH_AGE),
        "relatives": set(RELATIVES),
        "biopsy": set(BIOPSY),
        "biopsy_result": set(BIOPSY_RESULT),
        "biopsy_ah": set(BIOPSY_AH),
    }
    for field, values in wanted.items():
        missing = values - {form[field] for form in cases if field in form}
        if missing:
            raise SystemExit(f"The generated cases never use {field} = {sorted(missing)}")


def post_form(url, form):
    data = urllib.parse.urlencode(form).encode()
    try:
        with urllib.request.urlopen(url, data, timeout=30) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())


def get_json(url):
    with urllib.request.urlopen(url, timeout=30) as response:
        return json.loads(response.read())


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--output", default=DEFAULT_OUTPUT, type=pathlib.Path)
    args = parser.parse_args()
    base_url = args.base_url.rstrip("/")

    recorded = []
    for number, form in enumerate(build_cases(), start=1):
        status, body = post_form(f"{base_url}/calculate", form)
        if status != 200 or not body.get("success"):
            raise SystemExit(f"Case {number} was not calculated ({status}): {form} -> {body}")
        # The site returns the results as a JSON string inside the JSON body;
        # it is stored decoded so that a diff of this file is readable.
        recorded.append({"form": form, "status": status, "result": json.loads(body["message"])})
        time.sleep(0.05)
        if number % 50 == 0:
            print(f"{number} cases recorded")

    golden = {
        "source": f"{base_url}/calculate",
        "recorded": datetime.date.today().isoformat(),
        "site_version": get_json(f"{base_url}/api/version-info"),
        "seed": SEED,
        "cases": recorded,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(golden, indent=1) + "\n")
    print(f"Wrote {len(recorded)} cases to {args.output}")


if __name__ == "__main__":
    main()
