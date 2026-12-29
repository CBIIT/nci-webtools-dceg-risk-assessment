"""Direct tests of MelanomaRiskAssessmentTool.validateInput and getAbsoluteRisk.

The numbers the model produces are checked against the live site's results in
test_golden.py. These tests cover the rules around them: what each sex is asked,
how answers and regions are turned into the model's terms, and properties every
result must have.
"""
import hashlib
import json
import math

import pytest

from MratConstants import MratConstants
from mratRest import MelanomaRiskAssessmentTool as Tool

REGIONS = ["north", "central", "south"]

# The answers with the highest relative risk for each sex
MALE_HIGH = {"complexion": "0", "sunburn": "0", "big-moles": "1", "small-moles": "2", "freckling": "3", "damage": "0"}
FEMALE_HIGH = {"complexion": "0", "tan": "3", "small-moles": "2", "freckling": "3"}


def risk_for(form):
    """Validate and calculate, as the web API does; returns the decoded result."""
    form = dict(form)
    age, sex, region = Tool.validateInput(form)
    return json.loads(Tool.getAbsoluteRisk(form, age, sex, region))


# --- validateInput: a valid form ------------------------------------------------

def test_a_male_form_is_read_as_age_sex_and_region(male_form):
    assert Tool.validateInput(male_form) == (40, 0, 1)


def test_a_female_form_is_read_as_age_sex_and_region(female_form):
    assert Tool.validateInput(female_form) == (40, 1, 1)


@pytest.mark.parametrize("region, index", [("north", 0), ("central", 1), ("south", 2)])
def test_region_names_map_to_the_incidence_columns(male_form, region, index):
    assert Tool.validateInput({**male_form, "region": region})[2] == index


@pytest.mark.parametrize("age", ["20", "45", "70"])
def test_the_age_is_returned_as_a_whole_number(male_form, age):
    assert Tool.validateInput({**male_form, "age": age})[0] == int(age)


def test_a_woman_is_not_asked_the_questions_for_men(female_form):
    # No sunburn, big-moles or damage answers, and the form is still valid
    assert not {"sunburn", "big-moles", "damage"} & set(female_form)
    assert Tool.validateInput(female_form)[1] == 1


def test_a_man_is_not_asked_about_tanning(male_form):
    assert "tan" not in male_form
    assert Tool.validateInput(male_form)[1] == 0


# --- validateInput: missing answers ---------------------------------------------

@pytest.mark.parametrize("field", ["race", "age", "sunburn", "complexion", "big-moles", "small-moles", "freckling", "damage"])
@pytest.mark.parametrize("how", ["absent", "blank"])
def test_each_answer_a_man_must_give_is_named_when_missing(male_form, field, how):
    if how == "absent":
        del male_form[field]
    else:
        male_form[field] = ""

    with pytest.raises(KeyError) as error:
        Tool.validateInput(male_form)

    assert error.value.args[0] == f"Values are missing for {field}"


@pytest.mark.parametrize("field", ["race", "age", "complexion", "tan", "small-moles", "freckling"])
@pytest.mark.parametrize("how", ["absent", "blank"])
def test_each_answer_a_woman_must_give_is_named_when_missing(female_form, field, how):
    if how == "absent":
        del female_form[field]
    else:
        female_form[field] = ""

    with pytest.raises(KeyError) as error:
        Tool.validateInput(female_form)

    assert error.value.args[0] == f"Values are missing for {field}"


def test_several_missing_answers_are_listed_together(male_form):
    del male_form["sunburn"]
    del male_form["damage"]
    male_form["age"] = ""

    with pytest.raises(KeyError) as error:
        Tool.validateInput(male_form)

    assert error.value.args[0] == "Values are missing for age, sunburn, damage"


def test_a_blank_region_is_named(male_form):
    with pytest.raises(KeyError) as error:
        Tool.validateInput({**male_form, "region": ""})
    assert error.value.args[0] == "Values are missing for region"


def test_an_unknown_sex_is_named_as_missing(male_form):
    with pytest.raises(KeyError) as error:
        Tool.validateInput({**male_form, "gender": "Other"})
    assert error.value.args[0] == "Values are missing for gender"


def test_a_non_numeric_answer_is_mentioned_only_beside_a_missing_one(male_form):
    del male_form["damage"]
    male_form["sunburn"] = "yes"

    with pytest.raises(KeyError) as error:
        Tool.validateInput(male_form)

    assert error.value.args[0] == (
        "Values are missing for damage \n and the following was found to be a non-numeric value"
    )


# Recorded as the code behaves today: these are not reported as input errors.

def test_a_non_numeric_answer_on_its_own_passes_validation(male_form):
    assert Tool.validateInput({**male_form, "sunburn": "yes"}) == (40, 0, 1)


@pytest.mark.parametrize("age", ["19", "0", "71", "120"])
def test_an_age_outside_20_to_70_passes_validation(male_form, age):
    # A message about the age range is prepared but never returned or raised
    assert Tool.validateInput({**male_form, "age": age})[0] == int(age)


@pytest.mark.parametrize("field", ["region", "gender"])
def test_a_form_without_region_or_sex_fails_with_the_bare_field_name(male_form, field):
    del male_form[field]
    with pytest.raises(KeyError) as error:
        Tool.validateInput(male_form)
    assert error.value.args[0] == field


def test_an_unknown_region_fails_with_the_region_given(male_form):
    with pytest.raises(KeyError) as error:
        Tool.validateInput({**male_form, "region": "west"})
    assert error.value.args[0] == "west"


def test_a_non_numeric_age_fails_without_a_message_about_the_age(male_form):
    # "age" is noted as non-numeric, nothing is raised for it, and the function
    # then fails because it has no age to return
    with pytest.raises(UnboundLocalError):
        Tool.validateInput({**male_form, "age": "forty"})


# --- validateInput: regions divided by county -----------------------------------
# The constants once listed states, with California divided by county. Those
# entries are commented out today, but the code that reads them is still there.

@pytest.fixture()
def county_regions(monkeypatch):
    monkeypatch.setitem(MratConstants.RegionIndex, "CA", {"Alameda": 1, "Fresno": 2})


@pytest.mark.parametrize("county, index", [("Alameda", 1), ("Fresno", 2)])
def test_a_region_divided_by_county_uses_the_county(male_form, county_regions, county, index):
    assert Tool.validateInput({**male_form, "region": "CA", "county": county})[2] == index


def test_a_region_divided_by_county_needs_a_county(male_form, county_regions):
    with pytest.raises(KeyError) as error:
        Tool.validateInput({**male_form, "region": "CA", "county": ""})
    assert error.value.args[0] == "Values are missing for county"


def test_an_unknown_county_fails_with_the_county_given(male_form, county_regions):
    with pytest.raises(KeyError) as error:
        Tool.validateInput({**male_form, "region": "CA", "county": "Kern"})
    assert error.value.args[0] == "Kern"


# --- getAbsoluteRisk: the result ------------------------------------------------

def test_the_result_is_a_json_string_with_four_fields(male_form):
    text = Tool.getAbsoluteRisk(male_form, 40, 0, 1)

    assert isinstance(text, str)
    assert json.loads(text) == {"risk": 0.02, "gender": "male", "regionKey": "central", "ratio": 0}


def test_a_worked_example_for_the_start_of_an_age_band():
    # A 40-year-old man in the central region whose answers all have relative risk 1.
    # At the start of a band only that band's rates are used:
    #   incidence h1 = 0.144 x 0.0002350, death from other causes h2 = 0.0028355
    #   risk = h1 x (1 - e^(-5 x (h1 + h2))) / (h1 + h2)
    h1 = 0.144 * 0.0002350
    h2 = 0.0028355
    expected = h1 * (1 - math.exp(-5 * (h1 + h2))) / (h1 + h2)
    form = {"gender": "Male", "sunburn": "1", "complexion": "1", "big-moles": "0", "small-moles": "0", "freckling": "0", "damage": "1"}

    result = json.loads(Tool.getAbsoluteRisk(form, 40, 0, 1))

    assert result["risk"] == round(expected * 100, 2) == 0.02


def test_a_worked_example_between_two_age_bands():
    # A 43-year-old woman in the south with every high-risk answer: 2 years at the
    # 40-44 rates, then 3 years at the 45-49 rates for those still at risk.
    r = 1.926 * 1.802 * 5.154 * 3.856
    h11, h21 = 0.106 * 0.0002493 * r, 0.0014286
    h12, h22 = 0.106 * 0.0002848 * r, 0.0022175
    first = h11 * (1 - math.exp(-2 * (h11 + h21))) / (h11 + h21)
    second = h12 * math.exp(-2 * (h11 + h21)) * (1 - math.exp(-3 * (h12 + h22))) / (h12 + h22)

    result = json.loads(Tool.getAbsoluteRisk({"gender": "Female", **FEMALE_HIGH}, 43, 1, 2))

    assert result["risk"] == round((first + second) * 100, 2)
    assert result["risk"] > 0.9


@pytest.mark.parametrize("gender, expected", [("Male", "male"), ("Female", "female")])
def test_the_sex_is_returned_in_lower_case(male_form, female_form, gender, expected):
    form = male_form if gender == "Male" else female_form
    assert risk_for(form)["gender"] == expected


@pytest.mark.parametrize("region, wording", [("north", "northern"), ("central", "central"), ("south", "southern")])
def test_the_region_wording(male_form, region, wording):
    assert risk_for({**male_form, "region": region})["regionKey"] == wording


@pytest.mark.parametrize("risk_answers, risk, per_thousand", [
    ({}, 0.02, 0),
    ({"small-moles": "2"}, 0.08, 1),
    ({"small-moles": "2", "damage": "0"}, 0.22, 2),
    (MALE_HIGH, 2.41, 24),
])
def test_the_figure_per_thousand_is_the_risk_times_ten_rounded(male_form, risk_answers, risk, per_thousand):
    result = risk_for({**male_form, **risk_answers})
    assert (result["risk"], result["ratio"]) == (risk, per_thousand)
    assert isinstance(result["ratio"], int)


@pytest.mark.parametrize("age, region, risk, per_thousand", [
    (21, "central", 0.35, 3),
    (24, "south", 0.45, 5),
    (31, "south", 0.65, 7),
])
def test_a_risk_ending_in_5_is_not_always_rounded_the_same_way(female_form, age, region, risk, per_thousand):
    # Recorded as the code behaves today: the figure per thousand is worked out in
    # floating point, so 0.35% gives 3 in 1,000 while 0.45% gives 5 and 0.65% gives 7.
    result = risk_for({**female_form, **FEMALE_HIGH, "age": str(age), "region": region})
    assert (result["risk"], result["ratio"]) == (risk, per_thousand)


def test_the_sex_passed_in_decides_which_answers_are_used(male_form, female_form):
    both = {**male_form, **female_form}
    as_man = json.loads(Tool.getAbsoluteRisk({**both, "gender": "Male"}, 40, 0, 1))
    as_woman = json.loads(Tool.getAbsoluteRisk({**both, "gender": "Female"}, 40, 1, 1))

    assert as_man["risk"] == risk_for({**male_form, "complexion": both["complexion"],
                                       "small-moles": both["small-moles"], "freckling": both["freckling"]})["risk"]
    assert as_woman["risk"] == risk_for(female_form)["risk"]


def test_an_unknown_sex_cannot_be_calculated(female_form):
    with pytest.raises(TypeError):
        Tool.getAbsoluteRisk({**female_form, "gender": "Other"}, 40, None, 1)


# --- getAbsoluteRisk: properties ------------------------------------------------

@pytest.mark.parametrize("gender", ["Male", "Female"])
@pytest.mark.parametrize("region", REGIONS)
@pytest.mark.parametrize("age", range(20, 71))
def test_risk_is_a_percentage_rounded_to_two_places(male_form, female_form, gender, region, age):
    base = male_form if gender == "Male" else female_form
    high = MALE_HIGH if gender == "Male" else FEMALE_HIGH
    for answers in ({}, high):
        result = risk_for({**base, **answers, "region": region, "age": str(age)})
        assert 0 <= result["risk"] <= 100
        assert round(result["risk"], 2) == result["risk"]
        # "x in 1,000" is the percentage times ten, to the nearest whole number
        assert abs(result["ratio"] - result["risk"] * 10) <= 0.5 + 1e-9


@pytest.mark.parametrize("gender", ["Male", "Female"])
@pytest.mark.parametrize("age", [20, 33, 47, 65, 70])
def test_risk_rises_from_north_to_south(male_form, female_form, gender, age):
    base = male_form if gender == "Male" else female_form
    high = MALE_HIGH if gender == "Male" else FEMALE_HIGH
    north, central, south = (risk_for({**base, **high, "age": str(age), "region": region})["risk"] for region in REGIONS)
    assert north < central < south


@pytest.mark.parametrize("gender", ["Male", "Female"])
@pytest.mark.parametrize("region", REGIONS)
def test_the_high_risk_profile_rises_with_age(male_form, female_form, gender, region):
    base = male_form if gender == "Male" else female_form
    high = MALE_HIGH if gender == "Male" else FEMALE_HIGH
    risks = [risk_for({**base, **high, "region": region, "age": str(age)})["risk"] for age in range(20, 66)]
    # Incidence rises with every band; up to 65 the next band's rates still exist
    assert risks == sorted(risks)
    assert risks[0] < risks[-1]


# Each answer, against the answer with relative risk 1, with everything else at
# the high-risk values so that the difference is visible after rounding.
MALE_FACTORS = [
    ("sunburn", "1", "0"),
    ("complexion", "1", "0"),
    ("big-moles", "0", "1"),
    ("small-moles", "0", "1"),
    ("small-moles", "1", "2"),
    ("freckling", "0", "2"),
    ("damage", "1", "0"),
]
FEMALE_FACTORS = [
    ("tan", "0", "2"),
    ("complexion", "1", "0"),
    ("small-moles", "0", "1"),
    ("small-moles", "1", "2"),
    ("freckling", "0", "1"),
    ("freckling", "1", "2"),
]


@pytest.mark.parametrize("field, lower, higher", MALE_FACTORS)
def test_each_risk_factor_raises_the_risk_for_men(male_form, field, lower, higher):
    base = {**male_form, **MALE_HIGH, "age": "60", "region": "south"}
    assert risk_for({**base, field: lower})["risk"] < risk_for({**base, field: higher})["risk"]


@pytest.mark.parametrize("field, lower, higher", FEMALE_FACTORS)
def test_each_risk_factor_raises_the_risk_for_women(female_form, field, lower, higher):
    base = {**female_form, **FEMALE_HIGH, "age": "60", "region": "south"}
    assert risk_for({**base, field: lower})["risk"] < risk_for({**base, field: higher})["risk"]


@pytest.mark.parametrize("field, one, other", [
    ("complexion", "1", "2"),   # medium and dark
    ("freckling", "0", "1"),    # absent and mild
    ("freckling", "2", "3"),    # moderate and severe
])
def test_answers_the_male_model_treats_alike(male_form, field, one, other):
    base = {**male_form, **MALE_HIGH, "age": "60", "region": "south"}
    assert risk_for({**base, field: one}) == risk_for({**base, field: other})


@pytest.mark.parametrize("field, one, other", [
    ("complexion", "1", "2"),   # medium and dark
    ("tan", "0", "1"),          # deep and moderate tan
    ("tan", "2", "3"),          # light tan and no tan
    ("freckling", "2", "3"),    # moderate and severe
])
def test_answers_the_female_model_treats_alike(female_form, field, one, other):
    base = {**female_form, **FEMALE_HIGH, "age": "60", "region": "south"}
    assert risk_for({**base, field: one}) == risk_for({**base, field: other})


def test_the_male_model_does_not_use_a_tanning_answer(male_form):
    assert risk_for({**male_form, "tan": "3"}) == risk_for(male_form)


def test_the_female_model_does_not_use_the_answers_for_men(female_form):
    assert risk_for({**female_form, "sunburn": "0", "big-moles": "1", "damage": "0"}) == risk_for(female_form)


@pytest.mark.parametrize("field, value", [("complexion", "3"), ("small-moles", "3"), ("freckling", "4"), ("sunburn", "2"), ("big-moles", "2"), ("damage", "2")])
def test_an_answer_outside_the_tables_cannot_be_calculated(male_form, field, value):
    with pytest.raises(IndexError):
        risk_for({**male_form, field: value})


# --- getAbsoluteRisk: age bands -------------------------------------------------

@pytest.mark.parametrize("age", [71, 75, 90])
def test_an_age_over_70_cannot_be_calculated(male_form, age):
    # There are no rates beyond the 70 band
    with pytest.raises(IndexError):
        Tool.getAbsoluteRisk(male_form, age, 0, 1)


def test_age_70_uses_the_last_band_alone(male_form):
    h1 = 0.144 * 0.0010264 * 1.437 * 1.767 * 2.412 * 4.630 * 1.830 * 2.803
    h2 = 0.0382402
    expected = round(h1 * (1 - math.exp(-5 * (h1 + h2))) / (h1 + h2) * 100, 2)

    assert risk_for({**male_form, **MALE_HIGH, "age": "70", "region": "south"})["risk"] == expected


@pytest.mark.parametrize("age, low_risk, high_risk", [(19, 0.0, 0.4), (16, 0.0, 0.19), (10, 0.06, 8.08)])
def test_an_age_under_20_gives_a_figure_that_means_nothing(male_form, age, low_risk, high_risk):
    # Recorded as the code behaves today: there are no rates under 20, the first
    # band is used with a negative time span, and no error is raised. The figures
    # do not fall steadily with age and are not a risk of anything.
    assert json.loads(Tool.getAbsoluteRisk(male_form, age, 0, 2))["risk"] == low_risk
    assert json.loads(Tool.getAbsoluteRisk({**male_form, **MALE_HIGH}, age, 0, 2))["risk"] == high_risk


# --- The rate tables ---------------------------------------------------------------
# Results are rounded to a hundredth of a percent, so a small change to a rate
# (above all to a death rate) can leave every result above unchanged. The tables
# are therefore also checked directly.

def test_the_rate_tables_have_one_row_for_each_age_band_and_sex():
    assert len(MratConstants.SEX) == 2
    assert len(MratConstants.INCIDENCE) == len(MratConstants.MORTALITY) == 2
    for sex in (0, 1):
        assert len(MratConstants.INCIDENCE[sex]) == len(MratConstants.MORTALITY[sex]) == 11   # ages 20-24 ... 70+
        assert all(len(band) == 3 for band in MratConstants.INCIDENCE[sex])                      # north, central, south


def test_the_rates_rise_with_age_and_from_north_to_south():
    for sex in (0, 1):
        for band in MratConstants.INCIDENCE[sex]:
            assert band == sorted(band)
        for region in range(3):
            column = [band[region] for band in MratConstants.INCIDENCE[sex]]
            assert column == sorted(column)
        assert MratConstants.MORTALITY[sex] == sorted(MratConstants.MORTALITY[sex])


@pytest.mark.parametrize("table, digest", [
    ("INCIDENCE", "586091cdde43deafcffa6a6aa38f53f637e1a047daaa51bd910ad12565c2f3a9"),
    ("MORTALITY", "87c5a522d11c987ed39ad5c66fb6faa05ae59f8542e8e031ab9f13763d14a16c"),
])
def test_the_rate_tables_have_not_changed(table, digest):
    # A fingerprint of every number in the table. If a rate is changed on purpose,
    # re-record the reference results as well and update the fingerprint here:
    #   python -c "import hashlib, json; from MratConstants import MratConstants as C; print(hashlib.sha256(json.dumps(C.TABLE).encode()).hexdigest())"
    actual = hashlib.sha256(json.dumps(getattr(MratConstants, table)).encode()).hexdigest()
    assert actual == digest


def test_the_region_names():
    assert MratConstants.RegionIndex == {"north": 0, "central": 1, "south": 2}


def test_the_relative_risks():
    assert MratConstants.SEX == [0.144, 0.106]
    assert MratConstants.SUNBURN == [1.437, 1]
    assert MratConstants.MALE_COMPLEXION == [1.767, 1, 1]
    assert MratConstants.FEMALE_COMPLEXION == [1.802, 1, 1]
    assert MratConstants.TAN == [1, 1, 1.926, 1.926]
    assert MratConstants.BIG_MOLES == [1, 2.412]
    assert MratConstants.MALE_SMALL_MOLES == [1, 1.935, 4.630]
    assert MratConstants.FEMALE_SMALL_MOLES == [1, 2.512, 5.154]
    assert MratConstants.MALE_FRECKLING == [1, 1, 1.830, 1.830]
    assert MratConstants.FEMALE_FRECKLING == [1, 2.174, 3.856, 3.856]
    assert MratConstants.DAMAGE == [2.803, 1]
