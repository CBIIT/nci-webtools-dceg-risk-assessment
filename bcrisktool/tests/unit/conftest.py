"""Shared fixtures for the BCRAT backend tests."""
import pytest

from bcratRest import app as flask_app


@pytest.fixture()
def client():
    """A test client for the Flask app; no server or network involved.

    TESTING is left off on purpose so errors are handled exactly as they are
    in production (the route returns its own JSON error responses).
    """
    with flask_app.test_client() as test_client:
        yield test_client


@pytest.fixture()
def valid_form():
    """A complete, eligible form as the calculator page submits it.

    A 40-year-old White woman: first period at 12-13, first child at 20-24,
    one first-degree relative with breast cancer, no biopsy.
    """
    return {
        "race": "White",
        "age": "40",
        "age_period": "1",
        "childbirth_age": "1",
        "relatives": "1",
        "biopsy": "0",
    }
