# Development workflow

This document describes the reliable development workflow for the full
**WaruWenJo + HCW** application. It does **not** rebuild production images and
does not touch production‑style compose configuration.

## The one command to start development

```sh
./dev-up.sh
```

That is all. The script starts the whole development stack (see below) and
prints the mapped ports.

## What starts and how

Docker compose merges `docker-compose.yml` (production, left untouched) with
`docker-compose.dev.yml` (development overrides):

| Service     | Production (left as-is)                                                                                     | Development override in `docker-compose.dev.yml`                         | Auto-reload on source edit |
|-------------|--------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------|----------------------------|
| `api`       | `daphne` (no reload)                                                                                         | `python manage.py runserver` inside the same image (vendor packages kept) | yes (Django autoreload)    |
| `patient`   | nginx build of the Angular frontend                                                                          | `ng serve` with `src/` bind-mounted                                      | yes (HMR)                  |
| `practitioner` | nginx build of Angular frontend                                                                        | `ng serve` with `src/` bind-mounted                                      | yes (HMR)                  |
| `waruwenjo` | not in production stack (runs locally)                                                                       | `ng serve` with `src/` bind-mounted                                      | yes (HMR)                  |
| `admin`     | nginx + baked admin static                                                                                   | handled by the `api` runserver (Django admin templates/views reload)      | yes (Django)               |
| `db`, `redis`, `mailpit`, `livekit`, `minio` | production services | unchanged — always running                                                                 | no                         |

## How automatic updates work

* **API (`api` service):** the backend source is bind-mounted into the same
  container that runs `manage.py runserver`. Django's autoreloader watches
  `*.py` files (and templates in debug) and restarts the ASGI HTTP layer on
  change. The container already ships the Python packages (site-packages), so a
  source edit only reloads, never reinstalls.
* **Angular frontends:** `src/` is bind-mounted into each frontend's
  development image, and the image runs `ng serve`. The compiler hot-reloads
  (HMR / live reload) on edits. The dev server only needs the node toolchain +
  dependencies (installed once when the image is built).
  * The dev environment files are already compiled to point at
    `http://localhost:8000/api` / `ws://localhost:8000/ws` (patient uses
    `localhost:8000`, practitioner and WaruWenJo use the backend published on
    the host). The browser therefore reaches the backend through that published
    port, so API calls, cookies and routing stay exactly as they are.
* **Admin:** the Django admin templates/views/Python are rendered by the
  `api` runserver and reload automatically; the admin static assets are served
  the same way since debug serves static from disk.

No service is restarted just because you edited another service's source. Only
the service whose source changed is touched.

## Development scripts

From the repository root (`~/Downloads/hcw`):

| Command | Purpose |
|---------|---------|
| `./dev-up.sh` | Start the whole development stack (backend, frontends, DB, Redis, mailcatcher, media server). This is the single command you need. |
| `./dev-down.sh` | Stop the stack. Databases and `./data` volumes are preserved for your next start. |
| `./dev-migrate.sh` | Apply Django migrations (first time / after a schema change). |
| `./dev-provision.sh` | Provision the tenant (first time only). |

## Notable differences from production (by design)

* The `api` service runs Django's development server instead of `daphne` so it
  can auto-reload. Session/cookie behaviour and JWT authentication are unchanged.
* `CSRF_TRUSTED_ORIGINS` is widened to the development frontend origins
  (8081/8080/8082/4200) so the frontend API calls are permitted. No auth logic
  was changed.
* WaruWenJo, previously a local Angular dev server, now runs in the stack on
  `http://localhost:4200` with the same auto-reload. It is wired to the same
  backend.
* The production `patient`/`practitioner` nginx ports (8081/8080) are retained,
  so all documented URLs still work: patient :8081, practitioner :8080, backend
  :8000, admin :8082, WaruWenJo :4200.

## What needs a rebuild (vs a source edit)

* **Source-code edits** (Python, TypeScript, SCSS, HTML, JSON, asset files) →
  auto-reload on the next request; **no** rebuild.
* **Python dependency changes** (`requirements.txt`, `package.json`/yarn.lock,
  new npm packages) → rebuild the affected image.
* **Dockerfile / compose changes** → rebuild the affected image(s).
* **Admin Django static assets** (`backend/statics/**`) → `collectstatic` then a
  rebuild of the admin image (this is the production behaviour as well).
* **New Django migrations** → `./dev-migrate.sh` (or the `migrate` service
  already runs it on the first start of the API service).
* **New tenant setup** → `./dev-provision.sh`.
