# Deploy branches

Coditas Lab reads one `lab.yml` per branch root, and TrustLens is two Lab apps. CI builds one folder per app with `scripts/build-deploy.sh` and publishes each as a branch.

| Branch | Lab app | Contents |
|---|---|---|
| `trustlens` | API, built frontend and (later) the worker | `backend/`, `frontend-dist/`, [trustlens/lab.yml](trustlens/lab.yml) |
| `trustlens-scanner` | The scanner, in its own container | `runner/`, `rules/`, `infra/wsl/`, [trustlens-scanner/lab.yml](trustlens-scanner/lab.yml) |

The Angular build does not fit in a small Lab container, so CI builds it and the Lab only installs Python packages.

## Build and check a tree locally

```bash
cd frontend && npm ci && npm run build && cd ..
./scripts/build-deploy.sh /tmp/trustlens-deploy
```

Then run the `coditas-lab` skill's checker in each folder.

## Current state

- The `trustlens` app deploys from `main` with the `lab.yml` in the repository root, which builds the frontend on the Lab in a medium container.
- The `trustlens-scanner` app deploys from its own branch. It tests its sandbox at every start and refuses to scan if the host cannot isolate code.
