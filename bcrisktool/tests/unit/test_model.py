"""Direct tests of the risk model functions in BcratRunFunction.

The numbers the model produces are checked against the live site's results in
test_golden.py. These tests cover the rules around them: which answers each
race group ignores, how raw answers are grouped, and properties every result
must have.
"""
import itertools

import pytest
from BcratRunFunction import AbsoluteRisk, AverageRisk, RiskCalculation

HISPANIC = ["US Hispanic", "Foreign Hispanic"]
ASIAN = ["Chinese", "Japanese", "Filipino", "Hawaiian", "Islander", "Asian"]
RACES = ["White", "Black", "Other"] + HISPANIC + ASIAN


def absolute(race, age=40, to_age=None, menarche=1, biopsies=0, first_birth=1, relatives=0, rhyp=1.0):
    """The patient's risk, with ordinary answers unless a test overrides them."""
    to_age = to_age if to_age is not None else min(age + 5, 90)
    return RiskCalculation("Absolute", race, age, to_age, menarche, biopsies, first_birth, relatives, rhyp)


def average(race, age=40, to_age=None):
    to_age = to_age if to_age is not None else min(age + 5, 90)
    return RiskCalculation("Average", race, age, to_age, 0, 0, 0, 0, 1)


# --- Properties every result must have ---------------------------------------

@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("age", [35, 49, 50, 62, 85])
def test_risk_is_a_probability_and_lifetime_is_not_below_five_year(race, age):
    for five_year, lifetime in [
        (absolute(race, age), absolute(race, age, to_age=90)),
        (average(race, age), average(race, age, to_age=90)),
    ]:
        assert 0 < five_year < 1
        assert 0 < lifetime < 1
        assert lifetime >= five_year


@pytest.mark.parametrize("race", RACES)
def test_age_85_projects_to_the_cap_of_90(race):
    assert 0 < absolute(race, age=85, to_age=90) < 1


@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("to_age", [40, 39])
def test_projection_age_must_be_after_the_current_age(race, to_age):
    with pytest.raises(RuntimeError, match="projectionAge must be greater"):
        absolute(race, age=40, to_age=to_age)


@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("age", [40, 60])
def test_atypical_hyperplasia_answer_moves_the_risk_the_right_way(race, age):
    no = absolute(race, age, biopsies=1, rhyp=0.93)
    unknown = absolute(race, age, biopsies=1, rhyp=1.0)
    yes = absolute(race, age, biopsies=1, rhyp=1.82)
    assert no < unknown < yes


@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("age", [40, 60])
@pytest.mark.parametrize("first_birth", [0, 1, 2, 3, 98])
def test_more_affected_relatives_never_lowers_the_risk(race, age, first_birth):
    none, one, two = (absolute(race, age, first_birth=first_birth, relatives=n) for n in (0, 1, 2))
    assert none < one <= two


@pytest.mark.parametrize("race", RACES)
def test_a_biopsy_raises_the_risk(race):
    assert absolute(race, biopsies=0) < absolute(race, biopsies=1)


# --- Answers that a race group's model ignores or merges ---------------------

@pytest.mark.parametrize("race", RACES)
def test_no_births_is_treated_as_the_25_to_29_group(race):
    # Hispanic groups shift their first-birth categories down by one, so the
    # equivalent answer there is one step up.
    same_as = 3 if race in HISPANIC else 2
    assert absolute(race, first_birth=98) == absolute(race, first_birth=same_as)


def test_us_hispanic_ignores_age_at_first_period():
    assert absolute("US Hispanic", menarche=0) == absolute("US Hispanic", menarche=1) == absolute("US Hispanic", menarche=2)


def test_foreign_hispanic_uses_age_at_first_period():
    assert absolute("Foreign Hispanic", menarche=0) < absolute("Foreign Hispanic", menarche=2)


def test_black_ignores_age_at_first_birth():
    results = {absolute("Black", first_birth=value) for value in (0, 1, 2, 3, 98)}
    assert len(results) == 1


def test_black_merges_the_two_youngest_first_period_groups():
    assert absolute("Black", menarche=2) == absolute("Black", menarche=1)
    assert absolute("Black", menarche=1) > absolute("Black", menarche=0)


@pytest.mark.parametrize("race", HISPANIC)
def test_hispanic_merges_two_or_more_biopsies_with_one(race):
    assert absolute(race, biopsies=2) == absolute(race, biopsies=1)


@pytest.mark.parametrize("race", HISPANIC)
def test_hispanic_merges_the_20_to_24_and_25_to_29_first_birth_groups(race):
    assert absolute(race, first_birth=2) == absolute(race, first_birth=1)


@pytest.mark.parametrize("race", HISPANIC + ASIAN)
def test_hispanic_and_asian_merge_two_or_more_relatives_with_one(race):
    assert absolute(race, relatives=2) == absolute(race, relatives=1)


@pytest.mark.parametrize("race", ["White", "Black", "Other"])
def test_other_races_count_a_second_relative(race):
    assert absolute(race, relatives=2) > absolute(race, relatives=1)


def test_other_uses_the_white_model_for_the_patient():
    assert absolute("Other", biopsies=1, relatives=1) == absolute("White", biopsies=1, relatives=1)


def test_a_biopsy_counts_differently_from_age_50():
    # The model has a separate term for biopsies at 50 and over, so the ratio
    # between "one biopsy" and "none" changes across that birthday.
    def ratio(age):
        return absolute("White", age, biopsies=1) / absolute("White", age, biopsies=0)

    assert ratio(49) > ratio(50)


# --- The two wrapper functions (not used by the web route) -------------------

@pytest.mark.parametrize("raw, grouped", [(14, 0), (16, 0), (13, 1), (12, 1), (11, 2), (7, 2)])
def test_absolute_risk_groups_the_age_at_first_period(raw, grouped):
    assert AbsoluteRisk("White", 40, 45, raw, 0, 22, 0, 1.0) == absolute("White", menarche=grouped)


@pytest.mark.parametrize("raw, grouped", [(0, 0), (99, 0), (1, 1), (2, 2), (5, 2)])
def test_absolute_risk_groups_the_number_of_biopsies(raw, grouped):
    assert AbsoluteRisk("White", 40, 45, 12, raw, 22, 0, 1.0) == absolute("White", biopsies=grouped)


@pytest.mark.parametrize(
    "raw, grouped",
    [(98, 98), (99, 0), (19, 0), (20, 1), (24, 1), (25, 2), (29, 2), (30, 3), (45, 3)],
)
def test_absolute_risk_groups_the_age_at_first_birth(raw, grouped):
    assert AbsoluteRisk("White", 40, 45, 12, 0, raw, 0, 1.0) == absolute("White", first_birth=grouped)


@pytest.mark.parametrize("raw, grouped", [(0, 0), (99, 0), (1, 1), (2, 2), (4, 2)])
def test_absolute_risk_groups_the_number_of_relatives(raw, grouped):
    assert AbsoluteRisk("White", 40, 45, 12, 0, 22, raw, 1.0) == absolute("White", relatives=grouped)


@pytest.mark.parametrize("race", RACES)
def test_average_risk_ignores_the_patient_answers(race):
    with_answers = AverageRisk(race, 40, 45, 11, 2, 30, 2, 1.82)
    assert with_answers == average(race)
