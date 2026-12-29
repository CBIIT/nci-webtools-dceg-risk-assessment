# nci-webtools-dceg-risk-assessment

## Overview

This repository contains multiple risk assessment tools for cancer prevention and early detection research.

### Available Tools

- **bcrisktool** - Breast Cancer Risk Assessment Tool
- **colorectalcancerrisk** (ccrisktool) - Colorectal Cancer Risk Assessment Tool
- **melanomarisktool** (mrisktool) - Melanoma Risk Assessment Tool

## CI/CD Deployment

### Workflow Structure

Each tool has a dedicated GitHub Actions workflow for automated build and deployment:

- `.github/workflows/bcrisktool-deploy.yml` - Breast Cancer Risk Tool
- `.github/workflows/ccrisktool-deploy.yml` - Colorectal Cancer Risk Tool
- `.github/workflows/mrisktool-deploy.yml` - Melanoma Risk Tool

### Environment Mapping

Deployments support four tiers with different configurations:

| Tier | Description | Image Tier | Log Level | Use Case |
|------|-------------|-----------|-----------|----------|
| `dev` | Development | development | debug | Active development and testing |
| `qa` | Quality Assurance | development | info | QA validation and integration testing |
| `stage` | Staging | release | info | Pre-production validation |
| `prod` | Production | release | info | Live production environment |

### Deployment Process

#### 1. Manual Trigger

All workflows use manual dispatch (`workflow_dispatch`) with the following inputs:

- **tier**: Target environment (dev/qa/stage/prod)

#### 2. Build Steps

1. **Setup**
   - Checkout code with full git history

2. **Docker Build**
   - Configure AWS credentials using OIDC
   - Login to Amazon ECR
   - Build and push Docker images with tags:
     - `{IMAGE_TIER}-backend-{GIT_TAG}-{TIMESTAMP}`
     - `{IMAGE_TIER}-backend-latest`

3. **ECS Deployment**
   - Retrieve ECS configuration from SSM Parameter Store
   - Substitute environment variables in task definition
   - Register new task definition
   - Update ECS service with new task
   - Wait for service stability

### AWS Resources

Each tool deployment requires:

- **ECR Repository**: `{AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/{APP}`
- **ECS Cluster**: Retrieved from `/analysistools/{TIER}/{APP}/ecs_cluster`
- **ECS Service**: Retrieved from `/analysistools/{TIER}/{APP}/ecs_web_service`
- **Task Definition**: Retrieved from `/analysistools/{TIER}/{APP}/ecs_web_task`
- **IAM Role**: `arn:aws:iam::{AWS_ACCOUNT_ID}:role/github-actions-cicd`

### Environment Variables

Key environment variables set during deployment:

```bash
AWS_REGION=us-east-1
APP={bcrisktool|ccrisktool|mrisktool}
TIER={dev|qa|stage|prod}
IMAGE_TIER={development|release}
LOG_LEVEL={debug|info}
ECS_CPU_UNITS=256
ECS_MEMORY_UNITS=512
BACKEND_CONTAINER_PORT=80
```

### Running a Deployment

1. Navigate to Actions tab in GitHub
2. Select the appropriate workflow (bcrisktool/ccrisktool/mrisktool)
3. Click "Run workflow"
4. Select the target tier
5. Optionally configure rebuild and cache options
6. Click "Run workflow" to start deployment

### Task Definition Cleanup

Workflows automatically prune old task definition revisions, keeping only the 3 most recent versions to prevent accumulation.

## Testing

Automated tests live in each app's folder and run on every pull request (`.github/workflows/tests.yml`).

| App | Backend tests | Browser tests |
|---|---|---|
| Breast Cancer (`bcrisktool`) | yes | yes |
| Colorectal Cancer (`colorectalcancerrisk`) | yes | yes |
| Melanoma (`melanomarisktool`) | yes | yes |

Each app has two layers:

- **Backend tests** (`tests/unit`, pytest): call the Flask app directly, with no server and no network.
- **Browser tests** (`tests/e2e`, Playwright in Chromium): start the app's own development server and use the pages the way a person does. Requests to anything but that local server are blocked, so no analytics or outside site is contacted.

### Running the backend tests

Requires Python 3.13, the version the backend image runs.

```bash
cd bcrisktool    # or another app from the table above
python3.13 -m venv .venv
.venv/bin/python -m pip install -r server/requirements-test.txt

.venv/bin/python -m pytest          # run the tests
.venv/bin/python -m pytest --cov    # run them with coverage; fails under 80%
```

### Running the browser tests

Requires Node 24 and the Python environment above (the tests start the app with it).

```bash
cd bcrisktool    # or another app from the table above
npm ci
npx playwright install chromium

npx playwright test                           # run the tests; prints JavaScript coverage at the end
npx playwright show-report reports/e2e-html   # open the report of the last run
```

- The development server is started on a port of its own for each app (8129 for `bcrisktool`, 8179 for `colorectalcancerrisk`, 8039 for `melanomarisktool`). Set `E2E_PORT` to use another port, and `E2E_SERVER_LOG=1` to see the server's log.
- Reports are written to `reports/` (ignored by git): the HTML test report, the JavaScript coverage report (`reports/e2e-coverage/index.html`), and a screenshot and trace for each failed test.

### Reference results

Each app's `tests/fixtures/golden_calculate.json` holds 300 made-up forms with the results the production site returned for them. The backend tests replay every form against the local code and expect the same answers; the browser tests use some of them to check what the results page shows.

Re-record the file only when a change to the results is intended and has been reviewed. The diff of the file then shows exactly which answers moved.

```bash
cd bcrisktool    # or another app from the table above
.venv/bin/python tests/tools/record_golden.py                                              # from production
.venv/bin/python tests/tools/record_golden.py --base-url https://bcrisktool-qa.cancer.gov  # from another tier
```

The production address is built into each app's script; for another tier give that app's address (`https://ccrisktool-qa.cancer.gov` for `colorectalcancerrisk`, `https://mrisktool-qa.cancer.gov` for `melanomarisktool`).

This sends 300 calculation requests to the site named. It is the only part of the test setup that contacts a deployed site.

### Coverage

- **Python:** at least 80% as one combined figure for lines and branches taken together, set in each app's `.coveragerc`. The two are not checked separately, so one can be under 80% while the combined figure passes. The pull request check fails below the combined limit.
- **JavaScript:** measured for the app's `specificRat.js` and the shared `rat-commons/js` files. At least 80% of statements must be covered; the pull request check fails below that. Branches, functions and lines are reported without a limit. Locally the limit is only a warning, since one test file is often run on its own; `E2E_ENFORCE_COVERAGE=1 npx playwright test` applies it.

### Results in GitHub

Each pull request gets one check per app and layer, for example "bcrisktool backend" and "bcrisktool front end". The run's Summary page shows the number of tests and the coverage per file, and the full reports can be downloaded from the run's Artifacts.
