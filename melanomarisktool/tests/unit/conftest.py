"""Shared fixtures for the MRAT backend tests."""
import pytest

from mratRest import app as flask_app


@pytest.fixture()
def client():
    """A test client for the app.

    TESTING is left off on purpose so that errors are handled exactly as they
    are in production (the JSON error response, not a raised exception).
    """
    with flask_app.test_client() as test_client:
        yield test_client


@pytest.fixture()
def male_form():
    """A 40-year-old man in the central region with the lowest-risk answers."""
    return {
        "race": "0", "age": "40", "region": "central", "gender": "Male",
        "complexion": "1", "sunburn": "1", "big-moles": "0", "small-moles": "0",
        "freckling": "0", "damage": "1",
    }


@pytest.fixture()
def female_form():
    """A 40-year-old woman in the central region with the lowest-risk answers."""
    return {
        "race": "0", "age": "40", "region": "central", "gender": "Female",
        "complexion": "1", "tan": "0", "small-moles": "0", "freckling": "0",
    }
