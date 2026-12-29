"""Tests of the web API in mratRest: the routes, the response wrappers and how
errors are answered.

The numbers themselves are checked in test_golden.py and the rules behind them
in test_model.py.
"""
import json

import pytest

import mratRest
from mratRest import MelanomaRiskAssessmentTool as Tool

GENERAL_ERROR = {
    "errorType": "message",
    "message": "An internal error occurred while calculating risk. Please try again.",
    "success": False,
}


def calculate(client, form):
    return client.post("/calculate", data=form)


def result_of(response):
    """The results, which the API returns as a JSON string inside its JSON body."""
    assert response.status_code == 200
    return json.loads(response.get_json()["message"])


def assert_general_error(response):
    assert response.status_code == 400
    assert response.mimetype == "application/json"
    assert response.get_json() == GENERAL_ERROR


# --- Health and version -------------------------------------------------------

@pytest.mark.parametrize("path", ["/api/ping", "/api/ping/"])
def test_ping(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.get_data(as_text=True) == "true"


def test_version_info_comes_from_the_environment(client, monkeypatch):
    monkeypatch.setenv("LAST_UPDATED", "2026-01-02")
    monkeypatch.setenv("RELEASE_VERSION", "9.8.7")
    response = client.get("/api/version-info")
    assert response.status_code == 200
    assert response.get_json() == {"lastUpdated": "2026-01-02", "version": "9.8.7"}


def test_version_info_without_the_environment(client, monkeypatch):
    monkeypatch.delenv("LAST_UPDATED", raising=False)
    monkeypatch.delenv("RELEASE_VERSION", raising=False)
    assert client.get("/api/version-info").get_json() == {"lastUpdated": "N/A", "version": "N/A"}


# --- A valid request ----------------------------------------------------------

@pytest.mark.parametrize("form_name, gender", [("male_form", "male"), ("female_form", "female")])
def test_valid_request_returns_the_four_results(client, request, form_name, gender):
    response = calculate(client, request.getfixturevalue(form_name))

    assert response.status_code == 200
    assert response.mimetype == "application/json"
    body = response.get_json()
    assert set(body) == {"message", "success"}
    assert body["success"] is True
    assert isinstance(body["message"], str)
    result = json.loads(body["message"])
    assert set(result) == {"risk", "gender", "regionKey", "ratio"}
    assert result["gender"] == gender
    assert result["regionKey"] == "central"
    assert isinstance(result["risk"], float)
    assert isinstance(result["ratio"], int)


@pytest.mark.parametrize("race", ["0", "1"])
def test_the_race_answer_does_not_change_the_result(client, male_form, race):
    # The page shows a notice for patients who are not non-Hispanic white; the
    # calculation itself is the same.
    assert result_of(calculate(client, {**male_form, "race": race})) == result_of(calculate(client, male_form))


def test_answers_for_the_other_sex_are_ignored(client, male_form, female_form):
    with_extra = {**female_form, "sunburn": "0", "big-moles": "1", "damage": "0"}
    assert result_of(calculate(client, with_extra)) == result_of(calculate(client, female_form))
    assert result_of(calculate(client, {**male_form, "tan": "3"})) == result_of(calculate(client, male_form))


def test_a_field_the_api_does_not_know_is_ignored(client, male_form):
    assert result_of(calculate(client, {**male_form, "county": "Kern", "extra": "x"})) == result_of(calculate(client, male_form))


@pytest.mark.parametrize("age", ["20", "70"])
def test_both_ends_of_the_age_range_are_calculated(client, male_form, age):
    assert calculate(client, {**male_form, "age": age}).status_code == 200


# --- The response wrappers ----------------------------------------------------

def test_build_success_with_text():
    with mratRest.app.app_context():
        response = Tool.buildSuccess("done")
    assert response.status_code == 200
    assert response.mimetype == "application/json"
    assert response.get_json() == {"message": "done", "success": True}


def test_build_success_with_a_dictionary():
    with mratRest.app.app_context():
        response = Tool.buildSuccess({"risk": 1.5})
    assert response.status_code == 200
    assert response.get_json() == {"risk": 1.5, "success": True}


def test_build_failure_with_text():
    with mratRest.app.app_context():
        response = Tool.buildFailure("not done")
    assert response.status_code == 400
    assert response.mimetype == "application/json"
    assert response.get_json() == {"message": "not done", "errorType": "message", "success": False}


def test_build_failure_with_a_dictionary():
    with mratRest.app.app_context():
        response = Tool.buildFailure({"missing": ["age"]})
    assert response.status_code == 400
    assert response.get_json() == {"missing": ["age"], "success": False}


# --- Errors --------------------------------------------------------------------
# Every failure is answered with status 400 and the same general message. The
# details that validateInput works out (which answers are missing, the age range)
# are not returned. The tests record that behaviour so a change to it is noticed.

@pytest.mark.parametrize("field", ["race", "age", "region", "gender", "sunburn", "complexion", "big-moles", "small-moles", "freckling", "damage"])
@pytest.mark.parametrize("how", ["absent", "blank"])
def test_a_missing_answer_from_a_man_is_the_general_error(client, male_form, field, how):
    if how == "absent":
        del male_form[field]
    else:
        male_form[field] = ""
    assert_general_error(calculate(client, male_form))


@pytest.mark.parametrize("field", ["race", "age", "region", "gender", "complexion", "tan", "small-moles", "freckling"])
def test_a_missing_answer_from_a_woman_is_the_general_error(client, female_form, field):
    del female_form[field]
    assert_general_error(calculate(client, female_form))


def test_an_empty_form_is_the_general_error(client):
    assert_general_error(calculate(client, {}))


@pytest.mark.parametrize("field, value", [
    ("gender", "Other"), ("gender", "male"), ("region", "west"), ("region", "North"),
    ("age", "forty"), ("age", "40.5"), ("age", "-40"),
    ("sunburn", "yes"), ("sunburn", "2"), ("complexion", "3"), ("big-moles", "2"),
    ("small-moles", "3"), ("freckling", "4"), ("damage", "2"), ("damage", "1.0"),
])
def test_an_answer_that_cannot_be_used_is_the_general_error(client, male_form, field, value):
    assert_general_error(calculate(client, {**male_form, field: value}))


@pytest.mark.parametrize("age", ["71", "75", "100"])
def test_an_age_over_70_is_the_general_error(client, male_form, age):
    assert_general_error(calculate(client, {**male_form, "age": age}))


@pytest.mark.parametrize("age, risk", [("19", 0.0), ("10", 0.06)])
def test_an_age_under_20_is_calculated_anyway(client, male_form, age, risk):
    # The page only offers 20 to 70. The API accepts a younger age and returns a
    # figure that means nothing (see test_model.py).
    assert result_of(calculate(client, {**male_form, "age": age, "region": "south"}))["risk"] == risk


def test_a_non_numeric_race_is_calculated_anyway(client, male_form):
    # "race" is checked for being a number only when another answer is missing
    assert calculate(client, {**male_form, "race": "white"}).status_code == 200


def test_the_reason_is_not_shown_to_the_caller(client, male_form, capsys):
    del male_form["damage"]

    response = calculate(client, male_form)

    text = response.get_data(as_text=True)
    assert "damage" not in text
    assert "Traceback" not in text
    # It is printed for the server log
    assert "Values are missing for damage" in capsys.readouterr().out


def test_get_is_not_allowed_on_calculate(client):
    assert client.get("/calculate").status_code == 405


def test_an_unknown_address_is_not_found(client):
    assert client.get("/no-such-page").status_code == 404
