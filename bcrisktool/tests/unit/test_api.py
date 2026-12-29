"""Tests of the web API in bcratRest: input checks, error handling and the response.

The numbers themselves are checked in test_golden.py; these tests cover what the
API does around the calculation.
"""
import json

import pytest

REQUIRED = ["race", "age", "age_period", "childbirth_age", "biopsy"]
NUMERIC = ["age", "age_period", "childbirth_age", "biopsy"]
AGE_MESSAGE = "This tool cannot be used to assess risk for those under the age of 35 or over the age of 85."
HIGHER = "presented in red since hers is higher than"
LOWER = "presented in green since hers is lower than"
EQUAL = "presented in blue since hers is equal to"


def calculate(client, form):
    return client.post("/calculate", data=form)


def result_of(response):
    """The results, which the API returns as a JSON string inside its JSON body."""
    assert response.status_code == 200
    return json.loads(response.get_json()["message"])


def assert_rejected(response, missing=(), nonnumeric=(), message=()):
    assert response.status_code == 400
    assert response.get_json() == {
        "success": False,
        "missing": list(missing),
        "nonnumeric": list(nonnumeric),
        "message": list(message),
    }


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

def test_valid_request_returns_the_results(client, valid_form):
    response = calculate(client, valid_form)

    assert response.status_code == 200
    body = response.get_json()
    assert set(body) == {"message", "success"}
    assert body["success"] is True
    assert isinstance(body["message"], str)
    result = json.loads(body["message"])
    assert set(result) == {
        "risk", "averageFiveRisk", "message",
        "lifetime_patient_risk", "lifetime_average_risk", "lifetime_message",
        "patientColorPresented5Year", "patientColorPresentedLifetime",
    }
    for key in ("risk", "averageFiveRisk", "lifetime_patient_risk", "lifetime_average_risk"):
        assert isinstance(result[key], float)
        # Percentages, rounded to one decimal place
        assert 0 < result[key] < 100
        assert round(result[key], 1) == result[key]


def test_the_trailing_slash_is_optional(client, valid_form):
    assert result_of(client.post("/calculate/", data=valid_form)) == result_of(calculate(client, valid_form))


def test_calculate_only_accepts_post(client):
    assert client.get("/calculate").status_code == 405


# --- Missing answers ----------------------------------------------------------

def test_empty_form_names_every_required_field(client):
    assert_rejected(calculate(client, {}), missing=REQUIRED)


@pytest.mark.parametrize("field", REQUIRED)
def test_missing_field_is_named(client, valid_form, field):
    del valid_form[field]
    assert_rejected(calculate(client, valid_form), missing=[field])


@pytest.mark.parametrize("field", REQUIRED)
def test_blank_field_counts_as_missing(client, valid_form, field):
    valid_form[field] = ""
    assert_rejected(calculate(client, valid_form), missing=[field])


@pytest.mark.parametrize("race", ["Asian", "Hispanic"])
@pytest.mark.parametrize("sub_race", [None, ""])
def test_asian_and_hispanic_need_a_sub_race(client, valid_form, race, sub_race):
    valid_form["race"] = race
    if sub_race is not None:
        valid_form["sub_race"] = sub_race
    assert_rejected(calculate(client, valid_form), missing=["sub_race"])


@pytest.mark.parametrize("race", ["White", "Black", "Other"])
def test_other_races_ignore_a_sub_race(client, valid_form, race):
    valid_form["race"] = race
    plain = result_of(calculate(client, valid_form))
    valid_form["sub_race"] = "Chinese"
    assert result_of(calculate(client, valid_form)) == plain


# --- Answers that are not numbers ---------------------------------------------

@pytest.mark.parametrize("field", NUMERIC)
def test_non_numeric_field_is_named(client, valid_form, field):
    valid_form[field] = "abc"
    assert_rejected(calculate(client, valid_form), nonnumeric=[field])


def test_several_problems_are_reported_together(client, valid_form):
    del valid_form["race"]
    valid_form["age"] = "abc"
    valid_form["biopsy"] = ""
    assert_rejected(calculate(client, valid_form), missing=["race", "biopsy"], nonnumeric=["age"])


# --- Age limits ---------------------------------------------------------------

@pytest.mark.parametrize("age", ["34", "86", "0", "-40"])
def test_age_outside_35_to_85_is_rejected(client, valid_form, age):
    valid_form["age"] = age
    assert_rejected(calculate(client, valid_form), message=[AGE_MESSAGE])


@pytest.mark.parametrize("age", ["35", "85"])
def test_ages_35_and_85_are_accepted(client, valid_form, age):
    valid_form["age"] = age
    assert calculate(client, valid_form).status_code == 200


# --- Biopsy questions ---------------------------------------------------------

@pytest.mark.parametrize("biopsy", ["0", "99"])
def test_no_or_unknown_biopsy_ignores_the_follow_up_answers(client, valid_form, biopsy):
    valid_form["biopsy"] = "0"
    no_biopsy = result_of(calculate(client, valid_form))
    valid_form.update(biopsy=biopsy, biopsy_result="2", biopsy_ah="1.82")
    assert result_of(calculate(client, valid_form)) == no_biopsy


def test_a_biopsy_with_follow_up_answers_changes_the_result(client, valid_form):
    no_biopsy = result_of(calculate(client, valid_form))
    valid_form.update(biopsy="1", biopsy_result="2", biopsy_ah="1.82")
    assert result_of(calculate(client, valid_form))["risk"] > no_biopsy["risk"]


@pytest.mark.parametrize(
    "follow_up, missing",
    [
        ({}, ["biopsy_result", "biopsy_ah"]),
        ({"biopsy_ah": "1.0"}, ["biopsy_result"]),
        ({"biopsy_result": "1"}, ["biopsy_ah"]),
    ],
)
def test_a_biopsy_needs_both_follow_up_answers(client, valid_form, follow_up, missing):
    valid_form.update(biopsy="1", **follow_up)
    assert_rejected(calculate(client, valid_form), missing=missing)


@pytest.mark.parametrize("field", ["biopsy_result", "biopsy_ah"])
@pytest.mark.parametrize("value", ["abc", ""])
def test_non_numeric_biopsy_follow_up_is_named(client, valid_form, field, value):
    valid_form.update(biopsy="1", biopsy_result="1", biopsy_ah="1.0")
    valid_form[field] = value
    assert_rejected(calculate(client, valid_form), nonnumeric=[field])


# --- Relatives ----------------------------------------------------------------

def test_asian_two_relatives_gives_the_same_result_as_one(client, valid_form):
    valid_form.update(race="Asian", sub_race="Chinese", relatives="1")
    one = result_of(calculate(client, valid_form))
    valid_form["relatives"] = "2"
    assert result_of(calculate(client, valid_form)) == one


def test_white_two_relatives_gives_a_higher_risk_than_one(client, valid_form):
    one = result_of(calculate(client, valid_form))
    valid_form["relatives"] = "2"
    assert result_of(calculate(client, valid_form))["risk"] > one["risk"]


# --- Wording of the result ----------------------------------------------------

US_HISPANIC = {"race": "Hispanic", "sub_race": "US Hispanic"}
OTHER_ASIAN = {"race": "Asian", "sub_race": "Asian"}
WORDING_CASES = {
    "higher-higher": (
        {"race": "White", "age": "35", "age_period": "2", "childbirth_age": "1", "relatives": "1", "biopsy": "0"},
        HIGHER, HIGHER,
    ),
    "lower-lower": (
        {**US_HISPANIC, "age": "36", "age_period": "2", "childbirth_age": "0", "relatives": "0", "biopsy": "0"},
        LOWER, LOWER,
    ),
    "equal-equal": (
        {**OTHER_ASIAN, "age": "65", "age_period": "2", "childbirth_age": "2", "relatives": "0", "biopsy": "0"},
        EQUAL, EQUAL,
    ),
    "higher-equal": (
        {**OTHER_ASIAN, "age": "68", "age_period": "2", "childbirth_age": "0", "relatives": "0",
         "biopsy": "1", "biopsy_result": "1", "biopsy_ah": "1.0"},
        HIGHER, EQUAL,
    ),
    "higher-lower": (
        {"race": "Other", "age": "42", "age_period": "2", "childbirth_age": "98", "relatives": "0", "biopsy": "0"},
        HIGHER, LOWER,
    ),
    "equal-higher": (
        {**US_HISPANIC, "age": "35", "age_period": "1", "childbirth_age": "0", "relatives": "2",
         "biopsy": "1", "biopsy_result": "1", "biopsy_ah": "1.0"},
        EQUAL, HIGHER,
    ),
}


@pytest.mark.parametrize("form, five_year, lifetime", WORDING_CASES.values(), ids=WORDING_CASES.keys())
def test_the_sentences_compare_the_patient_with_the_average(client, form, five_year, lifetime):
    result = result_of(calculate(client, form))

    # The wording has to agree with the numbers it sits beside
    def expected(patient, average):
        return HIGHER if patient > average else LOWER if patient < average else EQUAL

    assert five_year == expected(result["risk"], result["averageFiveRisk"])
    assert lifetime == expected(result["lifetime_patient_risk"], result["lifetime_average_risk"])

    assert result["patientColorPresented5Year"] == five_year
    assert result["patientColorPresentedLifetime"] == lifetime
    assert result["message"] == (
        "Based on the information provided, the patient's estimated risk for developing invasive breast cancer "
        f"over the next 5 years is {result['risk']:g}%, {five_year} the average risk of "
        f"{result['averageFiveRisk']:g}% (presented in blue) for women of the same age and race/ethnicity "
        "in the general U.S. population."
    )
    assert result["lifetime_message"] == (
        "Based on the information provided, the woman's estimated risk for developing invasive breast cancer "
        f"over her lifetime (to age 90) is {result['lifetime_patient_risk']:g}%, {lifetime} the average risk of "
        f"{result['lifetime_average_risk']:g}% (presented in blue) for women of the same age and race/ethnicity "
        "in the general U.S. population."
    )


# --- Input the API does not check today ---------------------------------------
# These requests end in the general error handler (500) and not in a 400 that
# names the field. The tests record that behaviour so a change to it is noticed.

INTERNAL_ERROR = {
    "errorType": "message",
    "message": "An internal error occurred while calculating risk. Please try again.",
    "success": False,
}


def assert_internal_error(response):
    assert response.status_code == 500
    assert response.get_json() == INTERNAL_ERROR


def test_missing_relatives_is_an_internal_error(client, valid_form):
    del valid_form["relatives"]
    assert_internal_error(calculate(client, valid_form))


def test_non_numeric_relatives_is_an_internal_error(client, valid_form):
    valid_form["relatives"] = "abc"
    assert_internal_error(calculate(client, valid_form))


@pytest.mark.parametrize("field", NUMERIC)
def test_a_decimal_number_is_an_internal_error(client, valid_form, field):
    valid_form[field] = "40.5" if field == "age" else "1.5"
    assert_internal_error(calculate(client, valid_form))


def test_an_unknown_race_is_an_internal_error(client, valid_form):
    valid_form["race"] = "Martian"
    assert_internal_error(calculate(client, valid_form))


def test_the_internal_error_does_not_leak_details(client, valid_form):
    del valid_form["relatives"]
    text = calculate(client, valid_form).get_data(as_text=True)
    assert "Traceback" not in text
    assert "KeyError" not in text
