"""Record reference results for the MRAT calculation from a running site.

Sends a fixed, seeded set of made-up forms to <base-url>/calculate and saves each
form with the response it got. tests/unit/test_golden.py replays the saved forms
against the local code and expects the same answers, so a change to the model or
its constants that alters any result is caught.

Each form holds the fields the calculator page really sends: a man is asked about
sunburn, large moles and sun damage, a woman about tanning.

Run from the melanomarisktool folder (standard library only):

    python tests/tools/record_golden.py
    python tests/tools/record_golden.py --base-url https://mrisktool-qa.cancer.gov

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

DEFAULT_BASE_URL = "https://mrisktool.cancer.gov"
DEFAULT_OUTPUT = pathlib.Path(__file__).resolve().parents[1] / "fixtures" / "golden_calculate.json"
SEED = 12185
CASES = 300

# Every value the form can send (client/calculator.html)
GENDERS = ["Male", "Female"]
REGIONS = ["north", "central", "south"]
RACE = ["0", "1"]                       # non-Hispanic white / other (the page shows a notice)
COMPLEXION = ["0", "1", "2"]            # light / medium / dark
SMALL_MOLES = ["0", "1", "2"]
FRECKLING = ["0", "1", "2", "3"]
SUNBURN = ["0", "1"]                    # men
BIG_MOLES = ["0", "1"]                  # men
DAMAGE = ["0", "1"]                     # men
TAN = ["0", "1", "2", "3"]              # women
# Both ends of the allowed range, the start of a 5-year band and the years next to one
EDGE_AGES = [20, 21, 24, 25, 45, 69, 70]


def build_cases(count=CASES, seed=SEED):
    """The same list every time: each sex and region in turn, everything else seeded."""
    rng = random.Random(seed)
    groups = [(gender, region) for gender in GENDERS for region in REGIONS]
    cases = []
    for index in range(count):
        gender, region = groups[index % len(groups)]
        # The first passes through the groups use the edge ages; the rest are random
        edge = index // len(groups)
        age = EDGE_AGES[edge] if edge < len(EDGE_AGES) else rng.randint(20, 70)

        form = {
            # One patient in five is not non-Hispanic white
            "race": "1" if rng.random() < 0.2 else "0",
            "age": str(age),
            "region": region,
            "gender": gender,
            "complexion": rng.choice(COMPLEXION),
        }
        if gender == "Male":
            form["sunburn"] = rng.choice(SUNBURN)
            form["big-moles"] = rng.choice(BIG_MOLES)
        else:
            form["tan"] = rng.choice(TAN)
        form["small-moles"] = rng.choice(SMALL_MOLES)
        form["freckling"] = rng.choice(FRECKLING)
        if gender == "Male":
            form["damage"] = rng.choice(DAMAGE)
        cases.append(form)
    check_every_value_is_used(cases)
    return cases


def check_every_value_is_used(cases):
    wanted = {
        "race": set(RACE),
        "complexion": set(COMPLEXION),
        "small-moles": set(SMALL_MOLES),
        "freckling": set(FRECKLING),
        "sunburn": set(SUNBURN),
        "big-moles": set(BIG_MOLES),
        "damage": set(DAMAGE),
        "tan": set(TAN),
        "age": {str(age) for age in EDGE_AGES},
    }
    for gender in GENDERS:
        forms = [form for form in cases if form["gender"] == gender]
        for field, values in wanted.items():
            if not any(field in form for form in forms):
                continue  # a question the other sex is asked
            missing = values - {form[field] for form in forms if field in form}
            if missing:
                raise SystemExit(f"The generated {gender} cases never use {field} = {sorted(missing)}")
        if {form["region"] for form in forms} != set(REGIONS):
            raise SystemExit(f"The generated {gender} cases do not use every region")


def post_form(url, form, attempts=4):
    data = urllib.parse.urlencode(form).encode()
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(url, data, timeout=30) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())
        except urllib.error.URLError:
            # A dropped connection; the site itself answered nothing. Try again.
            if attempt == attempts:
                raise
            time.sleep(2 * attempt)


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
