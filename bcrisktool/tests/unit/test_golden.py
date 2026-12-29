"""Replays the forms recorded from the live site and expects the same answers.

The fixture is written by tests/tools/record_golden.py. No network is used here.
"""
import json
import pathlib

import pytest

GOLDEN_FILE = pathlib.Path(__file__).resolve().parents[1] / "fixtures" / "golden_calculate.json"
GOLDEN = json.loads(GOLDEN_FILE.read_text())


def case_id(case):
    form = case["form"]
    race = form.get("sub_race") or form["race"]
    return f"{race}-{form['age']}".replace(" ", "_")


def test_the_fixture_covers_every_form_value():
    forms = [case["form"] for case in GOLDEN["cases"]]

    def used(field):
        return {form[field] for form in forms if field in form}

    assert len(forms) >= 300
    assert used("race") == {"White", "Black", "Hispanic", "Asian", "Other"}
    assert used("sub_race") == {
        "US Hispanic", "Foreign Hispanic",
        "Chinese", "Japanese", "Filipino", "Hawaiian", "Islander", "Asian",
    }
    assert {"35", "85"} <= used("age")
    assert used("age_period") == {"0", "1", "2"}
    assert used("childbirth_age") == {"0", "1", "2", "3", "98"}
    assert used("relatives") == {"0", "1", "2"}
    assert used("biopsy") == {"0", "1", "99"}
    assert used("biopsy_result") == {"1", "2"}
    assert used("biopsy_ah") == {"1.82", ".93", "1.0"}


@pytest.mark.parametrize("case", GOLDEN["cases"], ids=case_id)
def test_calculation_matches_the_recorded_result(client, case):
    response = client.post("/calculate", data=case["form"])

    assert response.status_code == case["status"]
    body = response.get_json()
    assert body["success"] is True
    assert json.loads(body["message"]) == case["result"]
