"""Tests of the web API in ccrat: how raw answers become model categories,
the response, and error handling.

The numbers themselves are checked in test_golden.py. Most tests here replace
the model with a recorder, so that what the API passes to the model can be
checked one rule at a time.
"""
import json
import logging

import pytest

import ccrat

INTERNAL_ERROR = {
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


def assert_internal_error(response):
    assert response.status_code == 500
    assert response.get_json() == INTERNAL_ERROR


class ModelCalls:
    """Stands in for AbsRisk and AvgRisk and remembers what they were given."""

    NAMES = [
        "gender", "race", "age", "to_age", "sigmoid_polyps", "cigarette_years", "cigarettes_per_day",
        "no_nsaids", "no_ibuprofen", "family_history_crc", "vigorous_exercise",
        "weekly_veg_servings_lt5", "bmi_trend", "no_estrogen",
    ]

    def __init__(self):
        self.patient = []
        self.average = []

    def abs_risk(self, *args):
        self.patient.append(dict(zip(self.NAMES, args, strict=True)))
        return 0.012345

    def avg_risk(self, *args):
        self.average.append(dict(zip(self.NAMES, args, strict=True)))
        return 0.5

    @property
    def five_year(self):
        return self.patient[0]

    @property
    def lifetime(self):
        return self.patient[1]


@pytest.fixture()
def model(monkeypatch):
    calls = ModelCalls()
    monkeypatch.setattr(ccrat, "AbsRisk", calls.abs_risk)
    monkeypatch.setattr(ccrat, "AvgRisk", calls.avg_risk)
    return calls


def given(client, model, form, **changes):
    """Post the form with some answers changed (None removes one); return what the model was given."""
    form = {**form, **changes}
    for name, value in changes.items():
        if value is None:
            del form[name]
    assert calculate(client, form).status_code == 200
    return model.five_year


# --- Health and version -------------------------------------------------------

@pytest.mark.parametrize("path", ["/api/ping", "/api/ping/"])
def test_ping(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.get_data(as_text=True) == "true"


@pytest.mark.parametrize("path", ["/api/version-info", "/api/version-info/"])
def test_version_info_comes_from_the_environment(client, monkeypatch, path):
    monkeypatch.setenv("LAST_UPDATED", "2026-01-02")
    monkeypatch.setenv("RELEASE_VERSION", "9.8.7")
    response = client.get(path)
    assert response.status_code == 200
    assert response.get_json() == {"lastUpdated": "2026-01-02", "version": "9.8.7"}


def test_version_info_without_the_environment(client, monkeypatch):
    monkeypatch.delenv("LAST_UPDATED", raising=False)
    monkeypatch.delenv("RELEASE_VERSION", raising=False)
    assert client.get("/api/version-info").get_json() == {"lastUpdated": "N/A", "version": "N/A"}


# --- Turning form text into numbers ---------------------------------------------

def test_numeric_dict_converts_numbers_and_leaves_the_rest():
    converted = ccrat.numeric_dict({
        "whole": "12", "decimal": "5.5", "leading_dot": ".5", "zero": "0",
        "word": "Male", "negative": "-1", "empty": "", "spaced": " 7",
    })
    assert converted == {
        "whole": 12.0, "decimal": 5.5, "leading_dot": 0.5, "zero": 0.0,
        "word": "Male", "negative": "-1", "empty": "", "spaced": " 7",
    }
    assert all(isinstance(converted[name], float) for name in ("whole", "decimal", "leading_dot", "zero"))


def test_numeric_dict_does_not_change_the_form_it_was_given():
    form = {"age": "55"}
    ccrat.numeric_dict(form)
    assert form == {"age": "55"}


def test_numeric_dict_fails_on_a_number_with_two_points():
    with pytest.raises(ValueError):
        ccrat.numeric_dict({"weight": "1.2.3"})


# --- A valid request ----------------------------------------------------------

@pytest.mark.parametrize("form_name", ["male_form", "female_form"])
def test_valid_request_returns_the_four_results(client, request, form_name):
    response = calculate(client, request.getfixturevalue(form_name))

    assert response.status_code == 200
    body = response.get_json()
    assert set(body) == {"message", "success"}
    assert body["success"] is True
    assert isinstance(body["message"], str)
    result = json.loads(body["message"])
    assert set(result) == {"risk", "average5YearRisk", "patientLifetimeRisk", "averageLifetimeRisk"}
    for value in result.values():
        assert isinstance(value, float)
        # Percentages, rounded to one decimal place
        assert 0 < value < 100
        assert round(value, 1) == value
    assert result["patientLifetimeRisk"] >= result["risk"]
    assert result["averageLifetimeRisk"] >= result["average5YearRisk"]


def test_results_are_percentages_rounded_to_one_decimal(client, model, male_form):
    # The stand-in model returns 0.012345 for the patient and 0.5 for the average
    assert result_of(calculate(client, male_form)) == {
        "risk": 1.2, "average5YearRisk": 50.0, "patientLifetimeRisk": 1.2, "averageLifetimeRisk": 50.0,
    }


def test_the_trailing_slash_is_optional(client, male_form):
    assert result_of(client.post("/calculate/", data=male_form)) == result_of(calculate(client, male_form))


def test_the_model_is_asked_for_five_years_and_for_lifetime(client, model, male_form):
    calculate(client, male_form)

    assert [call["to_age"] for call in model.patient] == [60, 90]
    assert [call["to_age"] for call in model.average] == [60, 90]
    assert all(call["age"] == 55 for call in model.patient + model.average)
    # Apart from the end age, all four calls get the same answers
    without_end = [{k: v for k, v in call.items() if k != "to_age"} for call in model.patient + model.average]
    assert all(call == without_end[0] for call in without_end)


@pytest.mark.parametrize("age, five_year_end", [("45", 50), ("84", 89), ("85", 90), ("88", 90)])
def test_the_five_year_window_stops_at_90(client, model, male_form, age, five_year_end):
    calculate(client, {**male_form, "age": age})
    assert model.five_year["to_age"] == five_year_end
    assert model.lifetime["to_age"] == 90


def test_moderate_activity_is_not_used(client, male_form):
    low = result_of(calculate(client, {**male_form, "moderate_months": "0", "moderate_hours": "0.5"}))
    high = result_of(calculate(client, {**male_form, "moderate_months": "12", "moderate_hours": "5"}))
    assert low == high


# --- Race ---------------------------------------------------------------------

@pytest.mark.parametrize("race", ["White", "Black", "Asian"])
def test_non_hispanic_patients_keep_their_race(client, model, male_form, race):
    assert given(client, model, male_form, hispanic="1", race=race)["race"] == race


@pytest.mark.parametrize("race", ["White", "Black", "Asian", None])
def test_hispanic_overrides_the_race(client, model, male_form, race):
    assert given(client, model, male_form, hispanic="0", race=race)["race"] == "Hispanic"


# --- Body mass index ----------------------------------------------------------
# 5 ft 8 in: BMI 25 falls between 164 and 165 lb, BMI 30 between 197 and 198 lb.

@pytest.mark.parametrize("weight, group", [("120", 0), ("164", 0), ("165", 1), ("197", 1), ("198", 2), ("300", 2)])
def test_bmi_groups_for_men(client, model, male_form, weight, group):
    assert given(client, model, male_form, height_ft="5", height_in="8", weight=weight)["bmi_trend"] == group


@pytest.mark.parametrize("weight, group", [("120", 0), ("165", 0), ("197", 0), ("198", 1), ("300", 1)])
def test_bmi_groups_for_women(client, model, female_form, weight, group):
    assert given(client, model, female_form, height_ft="5", height_in="8", weight=weight)["bmi_trend"] == group


@pytest.mark.parametrize("feet, inches, weight, group", [
    ("6", "0", "184", 0), ("6", "0", "185", 1), ("6", "0", "221", 1), ("6", "0", "222", 2),
    ("5", "0", "127", 0), ("5", "0", "129", 1), ("6", "11", "293", 1), ("6", "11", "294", 2),
])
def test_bmi_uses_feet_and_inches_together(client, model, male_form, feet, inches, weight, group):
    assert given(client, model, male_form, height_ft=feet, height_in=inches, weight=weight)["bmi_trend"] == group


# --- Vigorous exercise ---------------------------------------------------------
# Hours a week x months / 12 gives the weekly average; the model wants it reversed
# (0 = more than 4 hours, 3 = none).

@pytest.mark.parametrize("hours, months, group", [
    ("5", "12", 0),      # 5 a week
    ("5", "10", 0),      # 4.17
    ("4", "12", 1),      # exactly 4 is not "more than 4"
    ("3.5", "12", 1),
    ("2.5", "12", 1),
    ("5", "6", 1),       # 2.5
    ("2", "12", 2),      # exactly 2 is not "more than 2"
    ("1.5", "12", 2),
    (".5", "1", 2),      # any at all
    ("0", "12", 3),
    ("5", "0", 3),
])
def test_vigorous_exercise_groups(client, model, male_form, hours, months, group):
    assert given(client, model, male_form, vigorous_hours=hours, vigorous_months=months)["vigorous_exercise"] == group


def test_no_vigorous_months_means_no_exercise(client, model, male_form):
    # The page leaves the hours out when the months are 0
    assert given(client, model, male_form, vigorous_months="0", vigorous_hours=None)["vigorous_exercise"] == 3


# --- Screening and polyps -------------------------------------------------------

@pytest.mark.parametrize("exam, polyp, group", [
    ("0", "1", 0),   # exam, no polyp
    ("0", "0", 2),   # exam, polyp found
    ("0", "2", 3),   # exam, polyp not known
    ("0", None, 3),  # exam, polyp question unanswered
    ("1", None, 1),  # no exam
    ("1", "0", 1),   # no exam: the polyp answer is not used
    ("2", None, 3),  # exam not known
    ("2", "0", 3),
    (None, None, 3),
])
def test_screening_groups(client, model, male_form, exam, polyp, group):
    assert given(client, model, male_form, exam=exam, polyp=polyp)["sigmoid_polyps"] == group


# --- Aspirin and other NSAIDs ---------------------------------------------------
# "Don't know" (3) is treated as "yes, takes it".

@pytest.mark.parametrize("aspirin, non_aspirin, no_nsaids, no_ibuprofen", [
    ("1", "1", 1, 1),   # takes neither
    ("0", "1", 0, 1),
    ("1", "0", 0, 0),
    ("0", "0", 0, 0),
    ("3", "1", 0, 1),
    ("1", "3", 0, 0),
    ("3", "3", 0, 0),
])
def test_nsaid_groups(client, model, male_form, aspirin, non_aspirin, no_nsaids, no_ibuprofen):
    passed = given(client, model, male_form, aspirin=aspirin, non_aspirin=non_aspirin)
    assert (passed["no_nsaids"], passed["no_ibuprofen"]) == (no_nsaids, no_ibuprofen)


# --- Vegetables ----------------------------------------------------------------
# Half a cup is one serving, so cups x 2 x times a week gives the weekly servings.

@pytest.mark.parametrize("times, cups, fewer_than_five", [
    ("0", None, 1),
    (".5", "6", 0),      # 6
    ("8.5", ".25", 1),   # 4.25
    ("11", ".25", 0),    # 5.5
    ("2.5", "1", 0),     # exactly 5 is not "fewer than 5"
    ("1.5", "1", 1),     # 3
    ("3.5", "1", 0),     # 7
])
def test_vegetable_groups(client, model, male_form, times, cups, fewer_than_five):
    passed = given(client, model, male_form, veg_servings=times, veg_amount=cups)
    assert passed["weekly_veg_servings_lt5"] == fewer_than_five


# --- Family history --------------------------------------------------------------

@pytest.mark.parametrize("family_cancer, family_count, relatives", [
    ("0", None, 0),
    ("1", "0", 1),    # one, or number not known
    ("1", "1", 2),    # two or more
    ("1", None, 1),
])
def test_family_history_groups(client, model, male_form, family_cancer, family_count, relatives):
    passed = given(client, model, male_form, family_cancer=family_cancer, family_count=family_count)
    assert passed["family_history_crc"] == relatives


# --- Smoking (men) ---------------------------------------------------------------

SMOKER = {"cigarettes": "0", "smoke_age": "20", "smoke_now": "1", "cigarettes_num": "2"}


@pytest.mark.parametrize("cigarettes", ["1", "2", None])
def test_men_who_have_not_smoked_have_no_smoking_years(client, model, male_form, cigarettes):
    passed = given(client, model, male_form, cigarettes=cigarettes)
    assert (passed["cigarette_years"], passed["cigarettes_per_day"]) == (0, 0)


@pytest.mark.parametrize("start, quit_age, group", [
    ("20", "20", 0),   # 0 years
    ("20", "21", 1),   # 1
    ("20", "35", 1),   # 15
    ("20", "36", 2),   # 16
    ("20", "55", 2),   # 35
    ("19", "55", 3),   # 36
])
def test_smoking_years_groups_for_a_former_smoker(client, model, male_form, start, quit_age, group):
    passed = given(client, model, male_form, **{**SMOKER, "smoke_age": start, "smoke_now": "0", "smoke_quit": quit_age})
    assert passed["cigarette_years"] == group


@pytest.mark.parametrize("age, start, group", [("55", "55", 0), ("55", "40", 1), ("55", "39", 2), ("55", "20", 2), ("56", "20", 3)])
def test_a_current_smoker_is_counted_up_to_his_age(client, model, male_form, age, start, group):
    passed = given(client, model, male_form, **{**SMOKER, "age": age, "smoke_age": start})
    assert passed["cigarette_years"] == group


@pytest.mark.parametrize("number", ["0", "1", "2", "3"])
def test_cigarettes_a_day_is_passed_on_as_given(client, model, male_form, number):
    assert given(client, model, male_form, **{**SMOKER, "cigarettes_num": number})["cigarettes_per_day"] == int(number)


def test_never_smoked_regularly_counts_as_not_smoking(client, male_form):
    # "Smoked 100 cigarettes: yes" with "Never smoked cigarettes regularly" (start age 0)
    # reaches the model as many years of smoking with no cigarettes a day, which the
    # model then treats as not smoking.
    never = result_of(calculate(client, male_form))
    not_regularly = result_of(calculate(client, {**male_form, "cigarettes": "0", "smoke_age": "0"}))
    assert not_regularly == never


def test_smoking_changes_the_result_for_a_man(client, male_form):
    assert result_of(calculate(client, {**male_form, **SMOKER}))["patientLifetimeRisk"] > \
        result_of(calculate(client, male_form))["patientLifetimeRisk"]


def test_smoking_answers_are_not_counted_for_a_woman(client, model, female_form):
    passed = given(client, model, female_form, **SMOKER)
    assert passed["cigarette_years"] == 0


# --- Periods and hormones (women) ------------------------------------------------

@pytest.mark.parametrize("answers, no_estrogen", [
    ({"period": "0"}, 0),                                               # still has periods
    ({"period": "1", "last_period": "0"}, 0),                           # last period within a year
    ({"period": "1", "last_period": "1"}, 0),                           # one to two years ago
    ({"period": "1", "last_period": "2", "hormones": "0"}, 0),          # over two years, takes hormones
    ({"period": "1", "last_period": "2", "hormones": "1"}, 1),          # over two years, no hormones
    ({"period": "1", "last_period": "2"}, 1),
    ({"period": "1"}, 1),
])
def test_estrogen_groups_for_women(client, model, female_form, answers, no_estrogen):
    del female_form["period"]
    assert given(client, model, female_form, **answers)["no_estrogen"] == no_estrogen


def test_estrogen_is_always_off_for_men(client, model, male_form):
    assert given(client, model, male_form, period="0", hormones="0", last_period="0")["no_estrogen"] == 1


# --- Errors --------------------------------------------------------------------
# The API does no checking of its own (the page checks before sending). Bad input
# ends in the general error handler. The tests record that behaviour so a change
# to it is noticed.

@pytest.mark.parametrize("field", ["gender", "age", "aspirin", "non_aspirin", "family_cancer"])
def test_a_missing_answer_is_an_internal_error(client, male_form, field):
    del male_form[field]
    assert_internal_error(calculate(client, male_form))


def test_a_missing_race_is_an_internal_error_unless_hispanic(client, male_form):
    del male_form["race"]
    assert_internal_error(calculate(client, male_form))
    assert calculate(client, {**male_form, "hispanic": "0"}).status_code == 200


def test_no_height_is_an_internal_error(client, male_form):
    del male_form["height_ft"]
    del male_form["height_in"]
    assert_internal_error(calculate(client, male_form))


@pytest.mark.parametrize("field", ["height_ft", "height_in", "weight", "hispanic", "exam", "veg_servings", "vigorous_months"])
def test_other_missing_answers_are_calculated_anyway(client, male_form, field):
    del male_form[field]
    assert calculate(client, male_form).status_code == 200


def test_an_empty_form_is_an_internal_error(client):
    assert_internal_error(calculate(client, {}))


@pytest.mark.parametrize("field, value", [
    ("age", "abc"), ("age", ""), ("gender", "Other"), ("race", "Other"),
    ("weight", "abc"), ("weight", "1.2.3"), ("height_ft", "-5"), ("non_aspirin", ""),
])
def test_an_answer_the_model_cannot_use_is_an_internal_error(client, male_form, field, value):
    assert_internal_error(calculate(client, {**male_form, field: value}))


def test_a_smoker_without_a_start_age_is_an_internal_error(client, male_form):
    assert_internal_error(calculate(client, {**male_form, "cigarettes": "0"}))


@pytest.mark.parametrize("field", ["aspirin", "exam", "polyp"])
def test_a_blank_answer_is_calculated_anyway(client, male_form, field):
    assert calculate(client, {**male_form, field: ""}).status_code == 200


@pytest.mark.parametrize("age", ["19", "44", "86", "89"])
def test_ages_outside_the_form_are_calculated_anyway(client, male_form, age):
    # The page only offers 45 to 85
    assert calculate(client, {**male_form, "age": age}).status_code == 200


@pytest.mark.parametrize("age", ["90", "95"])
def test_age_90_and_over_gives_zero_risk(client, male_form, age):
    assert result_of(calculate(client, {**male_form, "age": age})) == {
        "risk": 0.0, "average5YearRisk": 0.0, "patientLifetimeRisk": 0.0, "averageLifetimeRisk": 0.0,
    }


def test_a_decimal_age_is_cut_to_a_whole_number(client, male_form):
    assert result_of(calculate(client, {**male_form, "age": "55.9"})) == result_of(calculate(client, male_form))


def test_the_error_is_logged_and_not_shown(client, male_form, caplog):
    del male_form["gender"]
    with caplog.at_level(logging.ERROR, logger=ccrat.app.logger.name):
        response = calculate(client, male_form)

    assert "Traceback" in caplog.text
    assert "KeyError" in caplog.text
    text = response.get_data(as_text=True)
    assert "Traceback" not in text
    assert "KeyError" not in text


@pytest.mark.parametrize("method, path, status", [
    ("get", "/calculate", 405),
    ("get", "/no-such-page", 404),
    ("post", "/api/ping", 405),
])
def test_wrong_addresses_and_methods_get_their_own_status(client, method, path, status, caplog):
    with caplog.at_level(logging.ERROR, logger=ccrat.app.logger.name):
        response = getattr(client, method)(path)

    assert response.status_code == status
    body = response.get_json()
    assert body["success"] is False
    assert body["errorType"] == "message"
    assert body["message"]
    # Not a fault of the server, so nothing is written to the error log
    assert caplog.text == ""
