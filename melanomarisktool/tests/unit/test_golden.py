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
    return f"{form['gender']}-{form['region']}-{form['age']}"


def test_the_fixture_covers_every_form_value():
    forms = [case["form"] for case in GOLDEN["cases"]]
    assert len(forms) >= 300

    for gender, own_fields in [
        ("Male", {"sunburn": {"0", "1"}, "big-moles": {"0", "1"}, "damage": {"0", "1"}}),
        ("Female", {"tan": {"0", "1", "2", "3"}}),
    ]:
        of_this_sex = [form for form in forms if form["gender"] == gender]

        def used(field):
            return {form[field] for form in of_this_sex if field in form}

        assert used("region") == {"north", "central", "south"}
        assert used("race") == {"0", "1"}
        assert used("complexion") == {"0", "1", "2"}
        assert used("small-moles") == {"0", "1", "2"}
        assert used("freckling") == {"0", "1", "2", "3"}
        assert {"20", "25", "70"} <= used("age")
        for field, values in own_fields.items():
            assert used(field) == values


def test_each_form_holds_only_the_questions_for_its_sex():
    shared = {"race", "age", "region", "gender", "complexion", "small-moles", "freckling"}
    for case in GOLDEN["cases"]:
        form = case["form"]
        own = {"sunburn", "big-moles", "damage"} if form["gender"] == "Male" else {"tan"}
        assert set(form) == shared | own


@pytest.mark.parametrize("case", GOLDEN["cases"], ids=case_id)
def test_calculation_matches_the_recorded_result(client, case):
    response = client.post("/calculate", data=case["form"])

    assert response.status_code == case["status"]
    body = response.get_json()
    assert body["success"] is True
    assert json.loads(body["message"]) == case["result"]
