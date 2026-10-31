# Software architecture

A map of Huddle's layers and a short tour of the code. Couples is the only module so far, so every layer below has one example. The rules behind the layers are in `CLAUDE.md`.

## Map

- **Shared types:** `packages/shared/src/` → [`couples.ts`, `result.ts`, `dates.ts`, `i18n.ts`]
- **Core:** [`apps/api/src/couples/core.ts`]
- **Shell:** [`apps/api/src/couples/shell.ts`]
- **Ports:** [`apps/api/src/couples/ports.ts`, `apps/mobile/src/api/ports.ts`]
- **Fakes:** `apps/api/src/couples/` → [`fake-couples-repository.ts`, `couples-repository.shared-suite.ts`], plus [`apps/mobile/src/api/fake-huddle-api.ts`]
- **Adapters:** `apps/api/src/` → [`couples/postgres-couples-repository.ts`, `postgres/database.ts`, `postgres/migrations/0001-couples.ts`], plus [`apps/mobile/src/api/http-huddle-api.ts`]
- **Entry points and composition roots:** `apps/api/src/` → [`http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`], plus [`apps/mobile/src/composition.ts`]
- **UI:** `apps/mobile/src/` → [`home/HomeScreen.tsx`, `app/_layout.tsx`]

## Tour

### 1. Shared vocabulary

`packages/shared/src/couples.ts` and `result.ts`

Every layer imports from here, so these files define the terms the rest of the code uses.

- **`CoupleId`** is a branded UUID (`z.uuid().brand<"CoupleId">()`): TypeScript won't accept a plain string where one is expected. The only way to get one is by parsing, so every id that reaches the shell has already been validated.
- **`CoupleView`** is what the API sends back: `{ id, memberNames }`. It carries names only, and the app's translation catalog joins them into text like "Alex & Sam".
- **`DEMO_COUPLE_ID`** is a placeholder from the walking skeleton, and ticket 02 removes it.
- **`Result`** is how expected failures such as `"couple-not-found"` come back to the caller, as values instead of exceptions.

### 2. Core and shell

`apps/api/src/couples/core.ts` and `shell.ts`

- **Core** holds the domain types (`Couple`, `Member`) and pure functions. `toCoupleView` turns a `Couple` into the `CoupleView` the API returns. It imports nothing but shared types.
- **Shell** is the module's public operations. `makeCouples(deps)` receives its ports and returns them. `getCouple` loads through the repository, calls the core, and returns a `Result`. That load → core → return shape is the template every later operation follows.

### 3. Port, fake, shared suite and adapter

`apps/api/src/couples/` → `ports.ts`, `fake-couples-repository.ts`, `couples-repository.shared-suite.ts`, `postgres-couples-repository.ts`

- **Port:** `CouplesRepository` is a plain object type of functions (`findById`, `save`), written in domain terms.
- **Fake:** an in-memory `Map`, seeded with Couples. It stands in for Postgres in the fast suite and in the all-fakes backend.
- **Shared suite:** `describeCouplesRepository` is the single description of how any `CouplesRepository` behaves. The fast suite runs it against the fake, and the integration suite runs it against Postgres through Testcontainers, so the two can't drift apart.
- **Adapter:** the Postgres repository is the only code that knows about SQL (through Kysely). A Couple is stored as a `couples` row plus two ordered `members` rows. `postgres/database.ts` holds the connection and the migrator.

### 4. HTTP route and composition roots

`apps/api/src/http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`

- **Route:** `buildServer(deps)` depends only on the shell. `GET /couples/:coupleId` parses the id at the boundary (400 if malformed), calls the shell, and maps the `Result` to a 200 or a 404. It's an open lookup for the walking skeleton; ticket 02 scopes it to the signed-in Member's Couple.
- **Composition roots:** each one wires real or fake adapters into the shell. `composeWithFakes` seeds the demo Couple and needs no database. `composeWithPostgres` connects, migrates, and wires the Postgres adapter.
- **`main.ts`** picks a root from `HUDDLE_ADAPTERS` (`fakes` by default, or `postgres`) and listens on `0.0.0.0` so a phone on the local network can reach it.

### 5. The mobile app

`apps/mobile/src/` → `api/ports.ts`, `api/http-huddle-api.ts`, `api/fake-huddle-api.ts`, `composition.ts`, `home/HomeScreen.tsx`, `app/_layout.tsx`

The app uses the same pattern, with the API as its outside capability.

- **Port:** `HuddleApi`, whose `getCouple` returns a `Result` with `couple-not-found` or `unreachable`.
- **Adapters:** the HTTP adapter validates the response with the shared `CoupleView` schema and turns network failures and bad bodies into `unreachable` instead of throwing. The fake serves canned Couples for screen tests.
- **Composition:** `composition.ts` builds the HTTP adapter, pointed at the dev server's host on port 3000 unless `EXPO_PUBLIC_API_URL` is set.
- **UI:** `HomeScreen` receives the API as a prop and renders a loading, loaded or failed state as a discriminated union, with every string coming from the translation catalog. `_layout.tsx` initialises i18n with the device language before the router renders.
