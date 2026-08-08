# Vehicle Configurator & Showroom

> A dependency-free TypeScript domain model for a car configurator and dealership
> showroom. The domain layer has no frameworks, no persistence, no I/O — just the
> business rules, expressed as entities, value objects, aggregates, domain
> services, and repository ports.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)
![Verify](https://img.shields.io/github/actions/workflow/status/namuan/vehicle-configurator-domain/ci.yml?label=verify&logo=github)

## Features

- **Configurator** — build a vehicle from option groups (color, wheels, packages…), enforce compatibility rules, show
  MSRP + delivery + option pricing, and freeze the result.
- **Cart & dealer enquiry** — collect multiple finalized configurations, select an independent dealer, then submit the
  cart and contact details as an enquiry (without prematurely creating a purchase order).
- **Showroom** — stock management with a strict `available → reserved → sold`
  lifecycle, policy-aligned test-drive bookings, time-boxed reservations, and purchase orders.
- **Ports & adapters** — the domain declares repository ports (`VehicleCatalogRepository`, `DealerRepository`); HTTP
  adapters in `src/infrastructure/api/` fetch DTOs and map them into domain objects. Data sources can be swapped (HTTP
  API, database, in-memory) without touching the domain.
- **Application + UI** — `src/application/` holds a `JourneyService` (one method per use case, returning
  immutable view models); `src/ui/` holds the browser UI that only renders those views and dispatches intents. The UI
  holds no business rules.
- **Pure domain** — every dependency (ids, clock, event publisher, data-source ports) is injected; no framework, no I/O,
  fully deterministic and unit-testable.
- **`Result` over exceptions** — business failures are returned as typed
  `{ code, message, details }` errors; only programming errors throw.
- **Linted and formatted by [Biome](https://biomejs.dev)** — fast, zero-config-style lint + format with import sorting.
- **Invariant enforcement** — broken catalog definitions, invalid VINs, illegal state transitions, and currency mixing
  are all rejected at the boundary.

## Project structure

```
src/
├── domain/
│   ├── shared/            # Building blocks
│   │   ├── money.ts       #   Money value object (integer cents)
│   │   ├── vin.ts         #   VIN with FMVSS-115 check-digit validation
│   │   ├── time-slot.ts   #   Half-open appointment interval
│   │   ├── result.ts      #   ok()/fail() result type
│   │   ├── errors.ts      #   DomainError { code, message, details }
│   │   ├── customer.ts    #   Cross-context customer identity
│   │   └── entity.ts      #   Entity / AggregateRoot + event recording
│   ├── configurator/      # Manufacturer's configuration domain
│   │   ├── vehicle.ts     #   VehicleDefinition, OptionGroup, Option
│   │   ├── vehicle-catalog-repository.ts  # Port: catalog data source
│   │   ├── constraints.ts #   requires/excludes rules + cardinality checks
│   │   ├── price-calculator.ts
│   │   ├── configuration.ts      # Configuration aggregate
│   │   └── configurator-service.ts
│   ├── enquiry/           # Buyer journey to an independent dealer
│   │   ├── cart.ts        #   Multi-configuration cart and enquiry payload
│   │   ├── dealer.ts      #   Independent retail partner
│   │   ├── dealer-repository.ts  # Port: dealer data source
│   │   ├── enquiry.ts     #   Dealer-facing submitted enquiry
│   │   └── enquiry-service.ts
│   └── showroom/          # Manufacturer-owned showroom domain
│       ├── inventory.ts   #   Showroom aggregate + InventoryItem lifecycle
│       ├── test-drive.ts  #   Booking state machine
│       ├── reservation.ts #   Time-boxed hold with clock-driven expiry
│       ├── purchase-order.ts
│       └── showroom-service.ts
├── infrastructure/        # Adapters outside the domain
│   └── api/
│       ├── api-client.ts  #   ApiClient port + HttpApiClient + ApiError
│       ├── dto.ts         #   Wire shapes returned by the upstream APIs
│       ├── mappers.ts     #   DTO → domain mapping + payload guards
│       ├── vehicle-catalog-api-repository.ts
│       ├── dealer-api-repository.ts
│       └── seed-api.ts    #   In-memory ApiClient + seed DTOs (shared with demo)
│   ├── application/       # Application layer: use-case orchestration
│   │   ├── journey-service.ts  #   JourneyService facade
│   │   └── journey-view.ts     #   View models + domain → view mapping
│   └── ui/                # Presentation layer
│       ├── render.ts      #   View model → HTML (pure, testable)
│       ├── main.ts        #   Browser composition root (bundled by esbuild)
│       └── index.html     #   Static shell + brand CSS
├── index.ts               # Public exports
tests/                     # node:test suites + fixtures
demo.ts                    # End-to-end walkthrough (data via API ports)
```

## Concepts

### Shared building blocks (`src/domain/shared`)

| Type                       | Role                                                                            |
|----------------------------|---------------------------------------------------------------------------------|
| `Money`                    | Immutable amount stored as integer cents; cross-currency ops throw.             |
| `VIN`                      | Validated 17-char VIN incl. FMVSS-115 check digit (returns `Result`).           |
| `TimeSlot`                 | Half-open `[start, end)` interval with overlap/contains checks.                 |
| `DomainError`              | Serializable `{ code, message, details }` — never thrown for business outcomes. |
| `Result<T>`                | `ok(value) fail(error)` — business failures are returned, not thrown.           |
| `Entity` / `AggregateRoot` | Identity + in-memory domain-event recording (`drainEvents()`).                  |

### Configurator (`src/domain/configurator`)

- **`VehicleDefinition`** — an immutable catalog model (SKU, MSRP, delivery charge, option groups, options,
  compatibility constraints). Its constructor rejects structurally broken definitions (duplicate codes, unknown group
  refs, `maxSelections` > group size, constraints pointing at missing options).
- **`OptionGroup` / `Option`** — e.g. *Exterior color* (exactly 1), *Packages*
  (0–2), each option bound to a group with a price.
- **Constraints** — directional rules: `requires` (tow package ⇒ tow hitch)
  and `excludes` (sport ⇎ comfort), evaluated into `ConstraintViolation[]`.
- **`Configuration`** — the aggregate root. Mutable while being built, freezes on `finalize()`. Emits `configuration.option-selected/-deselected/
  finalized` events. `toSnapshot()` yields an immutable `ConfigurationSnapshot`.
- **`ConfiguratorService`** — orchestration: id/clock injection, validation reports, pricing breakdowns, event
  publishing.

### Enquiry (`src/domain/enquiry`)

The buyer journey from cart to dealer hand-off — a separate bounded context from
the manufacturer showroom:

- **`Cart`** — accepts only finalized configurations in one currency, captures the chosen independent `Dealer`, and
  becomes immutable once submitted. Its immutable `CartSubmission` carries every configuration and the customer's
  contact details.
- **`Dealer` / `DealerRepository`** — an independent retail partner read through the injected repository port; the
  context never seeds dealer data.
- **`Enquiry` / `EnquiryService`** — records the hand-off of a submitted cart to an independent dealer. Purchase
  orders and fulfilment deliberately remain out of scope.

### Showroom (`src/domain/showroom`)

- **`Showroom`** — the dealership aggregate: owns inventory, test drives, reservations, and orders.
- **`InventoryItem`** — one physical vehicle with a lifecycle state machine:
  `available → reserved → sold` (terminal), enforced via `transitionTo`.
- **`TestDriveBooking`** — `requested → confirmed → completed/cancelled`, booked against policy-aligned 30-minute slots
  on open weekdays.
- **`Reservation`** — time-boxed hold (`active → fulfilled/expired/cancelled`); expiry is checked against an injected
  clock.
- **`PurchaseOrder`** — binds a customer + finalized configuration snapshot (+ optional stock VIN for lot sales);
  `confirmed → paid → delivered`.
- **`ShowroomService`** — policies (slot grid, hold duration), cross-aggregate rules (no booking on reserved cars, no
  double-selling), and a customer registry (swap for a repository in a real app).

## Ports & adapters (API-backed data)

The domain never fetches its own data and contains no seed data. Data sources are declared as **ports** (repository
interfaces) inside `src/domain`, speaking only in domain types:

- `VehicleCatalogRepository` (`configurator`) — read the configurable vehicle catalog.
- `DealerRepository` (`enquiry`) — read the independent dealers.

`src/infrastructure/api/` provides the **adapters**: `HttpApiClient` performs the HTTP GETs, `dto.ts` describes the wire
shapes (prices as integer cents + currency), and `mappers.ts` converts DTOs into domain objects while the domain
constructors re-validate every invariant. `EnquiryService` depends on the
`DealerRepository` port, never on a concrete adapter, so the source can be swapped between an HTTP API, a database, or
in-memory fixtures without touching the domain. `demo.ts` wires an in-memory API stub through the same ports; production
points the ports at real endpoints with `HttpApiClient`.

## Application & UI layer (`src/application/` + `src/ui/`)

The browser UI follows the same layering rules as the domain:

- **`JourneyService`** is the application layer. Every method is one use case (configure, save to cart, choose
  dealer, submit enquiry) and returns an immutable `JourneyView` — plain data the UI can render. It orchestrates
  `ConfiguratorService` / `EnquiryService` and the repository ports; business failures become `notice`s or field
  errors on the view.
- **`render.ts`** is a pure function from `JourneyView` to HTML. No DOM, no events, no business rules — it is fully
  unit-tested.
- **`main.ts`** is the composition root: it wires the ports to their adapters (in-memory seed API for the demo;
  `HttpApiClient` in production), owns the DOM, and dispatches intents. Everything else on the page is a render of
  the current view.

```bash
npm run ui      # bundle with esbuild and open src/ui/index.html
```

### Screenshots

The full journey, driven end-to-end by a real Chromium through the QA scripts in
[`qa/`](qa/):

| Showroom floor | Configure the Sedan | Cart with two vehicles |
| --- | --- | --- |
| ![Showroom floor](docs/screenshots/01-catalog.png) | ![Configure the Sedan](docs/screenshots/02-configure-sedan.png) | ![Cart with two vehicles](docs/screenshots/03-cart-two-vehicles.png) |

| Choose a dealer | Personal details | Enquiry sent |
| --- | --- | --- |
| ![Choose a dealer](docs/screenshots/04-dealer.png) | ![Personal details](docs/screenshots/05-checkout.png) | ![Enquiry sent](docs/screenshots/06-enquiry-sent.png) |

| Dark mode | Mobile (390px) |
| --- | --- |
| ![Dark mode catalog](docs/screenshots/07-catalog-dark.png) | ![Mobile catalog](docs/screenshots/09-catalog-mobile.png) |

```bash
# regenerate the screenshots
python3 -m http.server 8123 &          # serve the app
node ~/.agents/skills/webapp-qa/scripts/qa-shots.mjs qa/shots-light.json
node ~/.agents/skills/webapp-qa/scripts/qa-shots.mjs qa/shots-dark.json
node ~/.agents/skills/webapp-qa/scripts/qa-shots.mjs qa/shots-mobile.json
node ~/.agents/skills/webapp-qa/scripts/qa-smoke.mjs qa/smoke.json
```

### GitHub Pages

The app is published as a static site. `.github/workflows/pages.yml` bundles it with
esbuild into a self-contained `site/` folder and deploys it on every push to
`main` (and manually via *Actions → Deploy to GitHub Pages → Run workflow*).

```bash
npm run build:site    # local preview: generates site/ (index.html + app.js)
python3 -m http.server 8137 --directory site   # then open http://localhost:8137
```

To enable the deploy:

1. Push the workflow (`.github/workflows/pages.yml`) to `main`.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The first run publishes to `https://<user>.github.io/<repo>/`; subsequent pushes deploy automatically.

The `site/` folder is generated and git-ignored — CI builds it fresh on every deploy, so no build artifacts are committed.

## Conventions

- **Business failures return `Result`, programming errors throw.** e.g.
  `selectOption` returns a `Result` for "already selected"; a `Money` mismatch throws because it's a bug.
- **Time is injected.** Aggregates/services take a `now: () => Date`, so expiry and slot logic is fully deterministic in
  tests (`tests/fixtures.ts`
  ships a `FakeClock`).
- **Events are drained, not thrown around.** Every aggregate records events; services collect and hand them to an
  injectable `EventPublisher`.

## Getting started

Requires **Node.js ≥ 22.10** (test-coverage thresholds need 22.10+).

```bash
npm install
npm run typecheck   # strict tsc
npm run lint        # biome check (lint + format + imports)
npm test            # build + node:test
npm run coverage    # 100% line/branch/function enforced
npm run demo        # run the end-to-end walkthrough
npm run format      # biome format --write .
```

## Quality gates

Every check must pass before anything reaches the remote. Run them all with one command:

```bash
npm run verify   # typecheck → biome → imports → void → knip → coverage (100%) → demo
```

Relative imports must use the **directory path** (`'../src'`), not an explicit
`'../src/index'`, and void-returning calls must not be used as values (`assert.equal(publish(), undefined)` is a
type-system assertion, not a test).
`scripts/check-imports.mjs` and `scripts/check-void-expression.mjs` enforce both in `verify` and CI.

The **pre-push hook** runs `verify` automatically on every `git push` and aborts the push on any failure. Install it
once per clone:

```bash
npm run hooks:install   # sets core.hooksPath to scripts/hooks
```

Emergency bypass (use deliberately, not habitually): `SKIP_VERIFY=1 git push`.

As the final backstop, GitHub Actions (`.github/workflows/ci.yml`) runs all four gates on Node 22 and 24 for every push
and pull request — so even a bypassed hook is caught remotely.

### Quick example

```ts
import {Money, VehicleDefinition, ConfiguratorService, unwrap} from './src';

const vehicle = new VehicleDefinition({ /* sku, basePrice, optionGroups, options */});

const configurator = new ConfiguratorService();
const configuration = configurator.createConfiguration(vehicle);

unwrap(configurator.selectOption(configuration, 'EXT_RED'));
unwrap(configurator.selectOption(configuration, 'WHEEL_20'));

configurator.report(configuration); // { isValid, violations, totalPrice }
unwrap(configurator.finalize(configuration)); // freeze — can no longer be modified
```

See `demo.ts` for the full journey in the terminal, or run `npm run ui` to drive the same journey in the browser:
browse an API-served catalog → configure and price two vehicles → save each to a cart → select an API-served dealer →
enter contact details → submit the complete enquiry.

## License

[MIT](LICENSE) © [namuan](https://github.com/namuan)
