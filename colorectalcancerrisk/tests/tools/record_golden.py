"""Record reference results for the CCRAT calculation from a running site.

Sends a fixed, seeded set of made-up forms to <base-url>/calculate and saves each
form with the response it got. tests/unit/test_golden.py replays the saved forms
against the local code and expects the same answers, so a change to the model or
its constants that alters any result is caught.

Each form holds the fields the calculator page really sends: a question that the
page turns off (for example the polyp question when no exam was done) is left out.

Run from the colorectalcancerrisk folder (standard library only):

    python tests/tools/record_golden.py
    python tests/tools/record_golden.py --base-url https://ccrisktool-qa.cancer.gov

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

DEFAULT_BASE_URL = "https://ccrisktool.cancer.gov"
DEFAULT_OUTPUT = pathlib.Path(__file__).resolve().parents[1] / "fixtures" / "golden_calculate.json"
SEED = 12184
CASES = 300

# Every value the form can send (client/calculator.html)
RACES = ["Hispanic", "White", "Black", "Asian"]  # "Hispanic" is hispanic=0 with no race field
GENDERS = ["Male", "Female"]
VEG_SERVINGS = ["0", ".5", "1.5", "3.5", "5.5", "8.5", "11"]
VEG_AMOUNT = [".25", "1", "2.25", "4", "6"]
MONTHS = [str(month) for month in range(13)]
MODERATE_HOURS = ["0.5", "1.5", "2.5", "3.5", "5"]
VIGOROUS_HOURS = ["0", ".5", "1.5", "2.5", "3.5", "5"]
THREE_WAY = ["0", "1", "2"]        # yes / no / don't know
NSAID = ["0", "1", "3"]            # yes / no / don't know
LAST_PERIOD = ["0", "1", "2"]
CIGARETTES_NUM = ["0", "1", "2", "3"]
# Both ends of the allowed range, and the ages where the 5-year window meets the cap at 90
EDGE_AGES = [45, 49, 50, 64, 65, 84, 85]
# Heights and weights around the BMI limits (25 and 30), plus the form's extremes
BODIES = [
    ("5", "8", "160"), ("5", "8", "164"), ("5", "8", "165"), ("5", "8", "197"), ("5", "8", "198"),
    ("6", "0", "184"), ("6", "0", "185"), ("6", "0", "221"), ("6", "0", "222"),
    ("5", "2", "163"), ("5", "2", "165"), ("3", "0", "50"), ("8", "11", "700"),
]


def build_cases(count=CASES, seed=SEED):
    """The same list every time: each race and sex in turn, everything else seeded."""
    rng = random.Random(seed)
    groups = [(race, gender) for race in RACES for gender in GENDERS]
    cases = []
    for index in range(count):
        race, gender = groups[index % len(groups)]
        # The first passes through the groups use the edge ages; the rest are random
        edge = index // len(groups)
        age = EDGE_AGES[edge] if edge < len(EDGE_AGES) else rng.randint(45, 85)

        form = {"hispanic": "0"} if race == "Hispanic" else {"hispanic": "1", "race": race}
        form.update(age=str(age), gender=gender)

        feet, inches, weight = rng.choice(BODIES) if rng.random() < 0.5 else (
            str(rng.randint(4, 6)), str(rng.randint(0, 11)), str(rng.randint(90, 320)))
        form.update(height_ft=feet, height_in=inches, weight=weight)

        form["veg_servings"] = rng.choice(VEG_SERVINGS)
        if form["veg_servings"] != "0":
            form["veg_amount"] = rng.choice(VEG_AMOUNT)
        form["moderate_months"] = rng.choice(MONTHS)
        if form["moderate_months"] != "0":
            form["moderate_hours"] = rng.choice(MODERATE_HOURS)
        form["vigorous_months"] = rng.choice(MONTHS)
        if form["vigorous_months"] != "0":
            form["vigorous_hours"] = rng.choice(VIGOROUS_HOURS)

        form["exam"] = rng.choice(THREE_WAY)
        if form["exam"] == "0":
            form["polyp"] = rng.choice(THREE_WAY)
        form["aspirin"] = rng.choice(NSAID)
        form["non_aspirin"] = rng.choice(NSAID)

        if gender == "Female":
            form["period"] = rng.choice(["0", "1"])
            if form["period"] == "1":
                form["last_period"] = rng.choice(LAST_PERIOD)
                if form["last_period"] == "2":
                    form["hormones"] = rng.choice(["0", "1"])

        form["family_cancer"] = rng.choice(["1", "0"])
        if form["family_cancer"] == "1":
            form["family_count"] = rng.choice(["0", "1"])

        if gender == "Male":
            # Two in three men have smoked, since that opens four more questions
            form["cigarettes"] = rng.choice(["0", "0", "0", "0", "1", "2"])
            if form["cigarettes"] == "0":
                # "0" is the option "Never smoked cigarettes regularly"
                form["smoke_age"] = "0" if rng.random() < 0.15 else str(rng.randint(12, age))
                if form["smoke_age"] != "0":
                    form["smoke_now"] = rng.choice(["1", "0"])
                    if form["smoke_now"] == "0":
                        form["smoke_quit"] = str(rng.randint(int(form["smoke_age"]), age))
                    form["cigarettes_num"] = rng.choice(CIGARETTES_NUM)
        cases.append(form)
    check_every_value_is_used(cases)
    return cases


def check_every_value_is_used(cases):
    wanted = {
        "hispanic": {"0", "1"},
        "race": {"White", "Black", "Asian"},
        "gender": set(GENDERS),
        "age": {str(age) for age in EDGE_AGES},
        "veg_servings": set(VEG_SERVINGS),
        "veg_amount": set(VEG_AMOUNT),
        "moderate_months": set(MONTHS),
        "moderate_hours": set(MODERATE_HOURS),
        "vigorous_months": set(MONTHS),
        "vigorous_hours": set(VIGOROUS_HOURS),
        "exam": set(THREE_WAY),
        "polyp": set(THREE_WAY),
        "aspirin": set(NSAID),
        "non_aspirin": set(NSAID),
        "period": {"0", "1"},
        "last_period": set(LAST_PERIOD),
        "hormones": {"0", "1"},
        "family_cancer": {"0", "1"},
        "family_count": {"0", "1"},
        "cigarettes": {"0", "1", "2"},
        "smoke_now": {"0", "1"},
        "cigarettes_num": set(CIGARETTES_NUM),
    }
    for field, values in wanted.items():
        missing = values - {form[field] for form in cases if field in form}
        if missing:
            raise SystemExit(f"The generated cases never use {field} = {sorted(missing)}")
    if not any(form.get("smoke_age") == "0" for form in cases):
        raise SystemExit('The generated cases never use smoke_age = "0"')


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
