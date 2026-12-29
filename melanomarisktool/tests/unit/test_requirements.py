"""The test environment must install the same app packages as the image."""
from pathlib import Path

SERVER = Path(__file__).resolve().parents[2] / "server"

# Needs Apache headers to build, so it is left out of the test environment.
IMAGE_ONLY = {"mod_wsgi"}
TEST_ONLY = {"pytest", "pytest-cov", "coverage"}


def read_pins(filename):
    pins = {}
    for line in (SERVER / filename).read_text().splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            name, version = line.split("==")
            pins[name.lower()] = version
    return pins


def test_app_packages_match_the_image():
    image = read_pins("requirements.txt")
    tests = read_pins("requirements-test.txt")

    for name in IMAGE_ONLY:
        image.pop(name)
    for name in TEST_ONLY:
        tests.pop(name)

    assert tests == image
