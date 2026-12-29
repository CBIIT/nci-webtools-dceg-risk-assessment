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
    race = form.get("race", "Hispanic")
    return f"{form['gender']}-{race}-{form['age']}"


def test_the_fixture_covers_every_form_value():
    forms = [case["form"] for case in GOLDEN["cases"]]

    def used(field):
        return {form[field] for form in forms if field in form}

    months = {str(month) for month in range(13)}
    assert len(forms) >= 300
    assert used("hispanic") == {"0", "1"}
    assert used("race") == {"White", "Black", "Asian"}
    assert used("gender") == {"Male", "Female"}
    assert {"45", "85"} <= used("age")
    assert used("veg_servings") == {"0", ".5", "1.5", "3.5", "5.5", "8.5", "11"}
    assert used("veg_amount") == {".25", "1", "2.25", "4", "6"}
    assert used("moderate_months") == months
    assert used("moderate_hours") == {"0.5", "1.5", "2.5", "3.5", "5"}
    assert used("vigorous_months") == months
    assert used("vigorous_hours") == {"0", ".5", "1.5", "2.5", "3.5", "5"}
    assert used("exam") == {"0", "1", "2"}
    assert used("polyp") == {"0", "1", "2"}
    assert used("aspirin") == {"0", "1", "3"}
    assert used("non_aspirin") == {"0", "1", "3"}
    assert used("period") == {"0", "1"}
    assert used("last_period") == {"0", "1", "2"}
    assert used("hormones") == {"0", "1"}
    assert used("family_cancer") == {"0", "1"}
    assert used("family_count") == {"0", "1"}
    assert used("cigarettes") == {"0", "1", "2"}
    assert used("smoke_now") == {"0", "1"}
    assert used("cigarettes_num") == {"0", "1", "2", "3"}
    assert "0" in used("smoke_age")


def test_every_race_is_recorded_for_both_sexes():
    groups = {(case["form"]["gender"], case["form"].get("race", "Hispanic")) for case in GOLDEN["cases"]}
    assert groups == {
        (gender, race) for gender in ("Male", "Female") for race in ("Hispanic", "White", "Black", "Asian")
    }


@pytest.mark.parametrize("case", GOLDEN["cases"], ids=case_id)
def test_calculation_matches_the_recorded_result(client, case):
    response = client.post("/calculate", data=case["form"])

    assert response.status_code == case["status"]
    body = response.get_json()
    assert body["success"] is True
    assert json.loads(body["message"]) == case["result"]
