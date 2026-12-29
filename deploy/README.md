# Deploy branches

Coditas Lab reads one `lab.yml` per branch root, and TrustLens is two Lab apps. CI builds one folder per app with `scripts/build-deploy.sh` and publishes each as a branch.

| Branch | Lab app | Contents |
|---|---|---|
| `trustlens` | API, built frontend and (later) the worker | `backend/`, `frontend-dist/`, [trustlens/lab.yml](trustlens/lab.yml) |
| `trustlens-scanner` | The scanner, in its own container | `runner/`, [trustlens-scanner/lab.yml](trustlens-scanner/lab.yml) |

The Angular build does not fit in a small Lab container, so CI builds it and the Lab only installs Python packages.

## Build and check a tree locally

```bash
cd frontend && npm ci && npm run build && cd ..
./scripts/build-deploy.sh /tmp/trustlens-deploy
```

Then run the `coditas-lab` skill's checker in each folder.

## Not done yet

- Nothing has been pushed or deployed. Both need the owner's approval.
- The `worker` service is added to `trustlens/lab.yml` when there is a worker to run.
- The scanner app installs no scanners yet. That waits for the Lab sandbox test ([details](../docs/lab-test-deployment.md)).
