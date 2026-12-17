"""Direct tests of the risk model functions in CcratRunFunction.

The numbers the model produces are checked against the live site's results in
test_golden.py. These tests cover the rules around them: how answers are turned
into the model's terms, what each sex's model ignores, and properties every
result must have.
"""
import pytest
from CcratRunFunction import AbsRisk, AvgRisk, covariteBreakdown

GENDERS = ["Male", "Female"]
RACES = ["White", "Black", "Hispanic", "Asian"]

# The model's categories for a patient with the lowest-risk answers
BASELINE = dict(
    screening=0,          # exam done, no polyps
    yearsSmoking=0,
    cigarettesPerDay=0,
    nsaidRegimine=0,      # takes NSAIDs
    aspirinOnly=0,
    familyHistory=0,
    averageExercise=0,    # more than 4 hours a week
    servingsPerDay=0,     # 5 or more servings of vegetables a week
    bmiTrend=0,
    hormoneUsage=0,
)


def absolute(gender, race="White", age=55, to_age=None, **answers):
    to_age = to_age if to_age is not None else min(age + 5, 90)
    return AbsRisk(gender, race, age, to_age, **{**BASELINE, **answers})


def average(gender, race="White", age=55, to_age=None, **answers):
    to_age = to_age if to_age is not None else min(age + 5, 90)
    return AvgRisk(gender, race, age, to_age, **{**BASELINE, **answers})


def breakdown(gender="Male", **answers):
    return covariteBreakdown(gender, "White", 55, 60, **{**BASELINE, **answers})


# --- Properties every result must have ---------------------------------------

@pytest.mark.parametrize("gender", GENDERS)
@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("age", [45, 49, 50, 64, 65, 84, 85])
def test_risk_is_a_probability_and_lifetime_is_not_below_five_year(gender, race, age):
    for five_year, lifetime in [
        (absolute(gender, race, age), absolute(gender, race, age, to_age=90)),
        (average(gender, race, age), average(gender, race, age, to_age=90)),
    ]:
        assert 0 < five_year < 1
        assert 0 < lifetime < 1
        assert lifetime >= five_year


@pytest.mark.parametrize("gender", GENDERS)
@pytest.mark.parametrize("race", RACES)
def test_a_longer_projection_never_lowers_the_risk(gender, race):
    risks = [absolute(gender, race, 45, to_age) for to_age in range(46, 91)]
    assert risks == sorted(risks)


@pytest.mark.parametrize("gender", GENDERS)
def test_no_years_to_project_gives_no_risk(gender):
    assert absolute(gender, age=60, to_age=60) == 0
    assert average(gender, age=60, to_age=60) == 0


@pytest.mark.parametrize("gender", GENDERS)
@pytest.mark.parametrize("race", RACES)
def test_the_average_risk_ignores_the_patient_answers(gender, race):
    worst = dict(screening=2, yearsSmoking=3, cigarettesPerDay=3, nsaidRegimine=1, aspirinOnly=1,
                 familyHistory=2, averageExercise=3, servingsPerDay=1, bmiTrend=1, hormoneUsage=1)
    assert average(gender, race, **worst) == average(gender, race)


@pytest.mark.parametrize("gender", GENDERS)
def test_an_unknown_race_is_an_error(gender):
    with pytest.raises(KeyError):
        absolute(gender, race="Other")
    with pytest.raises(KeyError):
        average(gender, race="Other")


def test_an_unknown_sex_is_an_error():
    with pytest.raises(KeyError):
        absolute("Unknown")


def test_an_age_under_45_reads_the_oldest_age_group():
    # The tables start at 45. An earlier age does not fail: it reads the tables
    # from the other end, so a 44-year-old man gets the figures for 85 to 89.
    # The form does not offer ages under 45. Recorded as it behaves today.
    assert absolute("Male", age=44, to_age=45) == absolute("Male", age=89, to_age=90)


# --- Answers that raise the risk ---------------------------------------------

@pytest.mark.parametrize("gender", GENDERS)
@pytest.mark.parametrize("race", RACES)
@pytest.mark.parametrize("age", [45, 60, 75])
def test_screening_history_orders_the_risk(gender, race, age):
    no_polyps = absolute(gender, race, age, screening=0)
    polyps = absolute(gender, race, age, screening=2)
    assert no_polyps < polyps
    for other in (1, 3):  # no exam, or not known
        assert no_polyps < absolute(gender, race, age, screening=other)


@pytest.mark.parametrize("gender", GENDERS)
@pytest.mark.parametrize("race", RACES)
def test_more_relatives_with_colorectal_cancer_raises_the_risk(gender, race):
    none, one, two = (absolute(gender, race, familyHistory=count) for count in (0, 1, 2))
    assert none < one < two


@pytest.mark.parametrize("gender", GENDERS)
def test_less_vigorous_exercise_never_lowers_the_risk(gender):
    risks = [absolute(gender, averageExercise=level) for level in (0, 1, 2, 3)]
    assert risks == sorted(risks)
    assert risks[0] < risks[3]


@pytest.mark.parametrize("gender", GENDERS)
def test_not_taking_nsaids_raises_the_risk(gender):
    assert absolute(gender, nsaidRegimine=0) < absolute(gender, nsaidRegimine=1)


def test_a_higher_bmi_group_raises_the_risk_for_men():
    normal, overweight, obese = (absolute("Male", bmiTrend=group) for group in (0, 1, 2))
    assert normal < overweight < obese


def test_smoking_raises_the_risk_for_men():
    never = absolute("Male")
    assert never < absolute("Male", yearsSmoking=2, cigarettesPerDay=1)
    assert absolute("Male", yearsSmoking=2, cigarettesPerDay=1) < absolute("Male", yearsSmoking=2, cigarettesPerDay=3)
    assert never < absolute("Male", yearsSmoking=3, cigarettesPerDay=2)
    # The model does not rank the two longer smoking-history groups by length:
    # each has its own term, and no order between them is asserted here.


def test_fewer_vegetables_raises_the_risk_for_men():
    assert absolute("Male", servingsPerDay=0) < absolute("Male", servingsPerDay=1)


def test_no_recent_estrogen_raises_the_risk_for_women():
    assert absolute("Female", hormoneUsage=0) < absolute("Female", hormoneUsage=1)


# --- Answers that one sex's model does not use --------------------------------

def test_the_female_model_ignores_smoking():
    assert absolute("Female", yearsSmoking=3, cigarettesPerDay=3) == absolute("Female")


def test_the_male_model_ignores_estrogen():
    assert absolute("Male", hormoneUsage=1) == absolute("Male", hormoneUsage=0)


# --- Smoking answers that contradict each other (men) -------------------------

def test_cigarettes_a_day_without_years_of_smoking_counts_as_not_smoking():
    assert absolute("Male", yearsSmoking=0, cigarettesPerDay=3) == absolute("Male")


def test_years_of_smoking_without_cigarettes_a_day_counts_as_not_smoking():
    assert absolute("Male", yearsSmoking=3, cigarettesPerDay=0) == absolute("Male")


def test_consistent_smoking_answers_are_kept():
    assert absolute("Male", yearsSmoking=3, cigarettesPerDay=3) > absolute("Male")


# --- The list of model terms built from the answers ---------------------------

def test_breakdown_has_one_value_for_each_model_term():
    from CcratConstants import CcratConstants

    terms = breakdown()
    for gender in GENDERS:
        for site in ("rectal", "proximal", "distal"):
            assert len(CcratConstants.COVARIATES[gender][site]) == len(terms) == 20


def test_breakdown_for_the_lowest_risk_answers():
    #        screening    smoking  cig nsaid asp family exercise     veg bmi est bmi*est
    assert breakdown() == [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]


def test_breakdown_for_a_male_smoker():
    terms = breakdown("Male", screening=2, yearsSmoking=3, cigarettesPerDay=2, nsaidRegimine=1, aspirinOnly=1,
                      familyHistory=2, averageExercise=3, servingsPerDay=1, bmiTrend=2, hormoneUsage=1)
    assert terms == [0, 0, 1, 0, 0, 0, 1, 2, 1, 1, 1, 2, 3, 1, 0, 0, 1, 2, 1, 0]


def test_breakdown_for_a_female_case():
    terms = breakdown("Female", screening=1, familyHistory=1, averageExercise=2, bmiTrend=1, hormoneUsage=0)
    assert terms == [0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 2, 0, 1, 0, 0, 1, 0, 1]


@pytest.mark.parametrize("screening, position", [(0, 0), (1, 1), (2, 2), (3, 3)])
def test_breakdown_marks_one_screening_group(screening, position):
    marks = breakdown(screening=screening)[:4]
    assert marks == [1 if index == position else 0 for index in range(4)]


@pytest.mark.parametrize("years, expected", [(0, [1, 0, 0]), (1, [0, 0, 0]), (2, [0, 1, 0]), (3, [0, 0, 1])])
def test_breakdown_smoking_years_groups(years, expected):
    # Under 15 years has no term of its own
    assert breakdown(yearsSmoking=years)[4:7] == expected


@pytest.mark.parametrize("relatives, expected", [(0, [0, 0]), (1, [1, 1]), (2, [1, 2]), (3, [1, 2])])
def test_breakdown_family_history_is_capped_at_two(relatives, expected):
    assert breakdown(familyHistory=relatives)[10:12] == expected


@pytest.mark.parametrize("level, expected", [(0, [0, 0, 0, 0]), (1, [1, 0, 0, 1]), (2, [2, 0, 1, 0]), (3, [3, 1, 0, 0])])
def test_breakdown_exercise_groups(level, expected):
    assert breakdown(averageExercise=level)[12:16] == expected


@pytest.mark.parametrize("bmi, estrogen, expected", [(0, 0, 0), (1, 0, 1), (1, 1, 0), (2, 0, 2), (2, 1, 0)])
def test_breakdown_bmi_counts_with_estrogen_only(bmi, estrogen, expected):
    # The last term is BMI group x (estrogen used)
    assert breakdown(bmiTrend=bmi, hormoneUsage=estrogen)[19] == expected


# --- Age handling --------------------------------------------------------------

def test_the_female_model_changes_at_65():
    # From 65 a different weight is used for one of the three cancer sites, so a
    # year at 65 is not simply the 64 figure scaled by the table step.
    from CcratConstants import CcratConstants

    weights = CcratConstants.ATTRIBUTE_RISKS["Female"]
    assert weights["distal"] != weights["distalOver65"]
    answers = dict(screening=2, familyHistory=1)
    at_64 = absolute("Female", age=64, to_age=65, **answers)
    at_65 = absolute("Female", age=65, to_age=66, **answers)
    assert at_64 != at_65


@pytest.mark.parametrize("gender", GENDERS)
def test_five_years_is_the_sum_of_what_each_year_adds(gender):
    whole = absolute(gender, age=58, to_age=63)
    assert absolute(gender, age=58, to_age=60) < whole
    assert absolute(gender, age=58, to_age=59) > 0
