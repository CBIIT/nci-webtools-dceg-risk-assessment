"""Shared fixtures for the CCRAT backend tests."""
import pytest

from ccrat import app as flask_app


@pytest.fixture()
def client():
    """A test client for the app.

    TESTING is left off on purpose so that errors are handled exactly as they
    are in production (the JSON error response, not a raised exception).
    """
    with flask_app.test_client() as test_client:
        yield test_client


def _shared_answers():
    return {
        "hispanic": "1",
        "race": "White",
        "age": "55",
        "height_ft": "5",
        "height_in": "8",
        "weight": "160",
        "veg_servings": "5.5",
        "veg_amount": "1",
        "moderate_months": "6",
        "moderate_hours": "1.5",
        "vigorous_months": "6",
        "vigorous_hours": "1.5",
        "exam": "0",
        "polyp": "1",
        "aspirin": "1",
        "non_aspirin": "1",
        "family_cancer": "0",
    }


@pytest.fixture()
def male_form():
    """A 55-year-old non-Hispanic White man of normal weight who never smoked,
    screened with no polyps, no NSAIDs, no family history."""
    return {**_shared_answers(), "gender": "Male", "cigarettes": "1"}


@pytest.fixture()
def female_form():
    """The same answers for a woman who still has periods."""
    return {**_shared_answers(), "gender": "Female", "period": "0"}
