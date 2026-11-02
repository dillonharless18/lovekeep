# Software architecture

A map of Kin's layers and a short tour of the code. The modules so far are Households and Sessions (sign-in). The rules behind the layers are in `CLAUDE.md`.

## Map

- **Shared types:** `packages/shared/src/` → [`households.ts`, `sessions.ts`, `result.ts`, `dates.ts`, `i18n.ts`]
- **Core:** `apps/api/src/` → [`households/core.ts`, `sessions/core.ts`]
- **Shell:** `apps/api/src/` → [`households/shell.ts`, `sessions/shell.ts`]
- **Ports:** `apps/api/src/` → [`households/ports.ts`, `sessions/ports.ts`, `ids/ports.ts`], plus `apps/mobile/src/` → [`api/ports.ts`, `sign-in/ports.ts`, `session/ports.ts`]
- **Fakes:** a `fake-*` file beside every port, and a `*.shared-suite.ts` for each repository
- **Adapters:** `apps/api/src/` → [`households/postgres-households-repository.ts`, `sessions/postgres-sessions-repository.ts`, `sessions/apple-identity-verifier.ts`, `sessions/crypto-token-generator.ts`, `ids/crypto-id-generator.ts`, `postgres/`], plus `apps/mobile/src/` → [`api/http-kin-api.ts`, `sign-in/expo-apple-sign-in.tsx`, `session/secure-session-store.ts`]
- **Entry points and composition roots:** `apps/api/src/` → [`http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`], plus `apps/mobile/src/` → [`composition.ts`, `app/_layout.tsx`]
- **UI:** `apps/mobile/src/` → [`AppRoot.tsx`, `session/SessionProvider.tsx`, `onboarding/`, `sign-in/SignInScreen.tsx`, `household/`, `home/`, `app/`]

## Tour

### 1. Shared vocabulary

`packages/shared/src/households.ts`, `sessions.ts` and `result.ts`

Every layer imports from here, so these files define the terms the rest of the code uses.

- **Branded ids:** `HouseholdId` and `MemberId` are UUIDs that TypeScript won't accept as plain strings. The only way to get one is by parsing, so every id past the boundary has been validated.
- **`HouseholdView`** is what the API sends back: `{ id, language, members }`. It holds two or more Members, in order, and exactly one of them is `you`. Each Member has a name, an optional email, `linked` (signed in on their own device) and `you` (the Member the viewer is). It holds no display text; the app's translation catalog builds strings like "Welcome, Alex & Sam".
- **`HouseholdSetup` and `HouseholdChanges`** are the setup and edit inputs, and they carry the name and email rules both sides validate with.
  - Setup takes `yourName` and one or more `otherMembers`, at most `MAX_MEMBERS` (10) in all.
  - Changes name each Member by id, so an edit can reach any Member of the Household.
- **`SignInRequest` and `SignInResponse`** cover sign-in. `DEV_IDENTITY_TOKEN` is the identity token the all-fakes backend accepts, for local development.
- **`Result`** is how expected failures such as `"household-not-set-up"` come back to the caller, as values instead of exceptions.

### 2. Core and shell

`apps/api/src/households/core.ts` and `shell.ts`, and `sessions/core.ts` and `shell.ts`

- **Households core:**
  - `setUpHousehold` makes the signed-in user the linked first Member and every other Member unlinked, in the order given. It refuses if a Household already exists.
  - `updateHousehold` edits Members' names and emails. It refuses a change to a Member outside the Household (`member-not-in-household`), and a change to another linked Member's email (`email-owned-by-member`): a linked Member's email is theirs, and only they can change it. Sending that email back unchanged is allowed.
  - It returns the edited Household plus the writes: only the Members and values that differ from what it loaded, so an edit from a stale screen can't put back a value someone changed since.
  - `toHouseholdView` shapes the response.
  - Ids come in as arguments, so the core stays pure.
- **Households shell:** `makeHouseholds(deps)` follows the load → core → save pattern. Every operation takes the signed-in identity, not a Household id, so it can only ever reach that person's own Household.
- **Sessions:** `signIn` asks the identity verifier who the Apple token belongs to and issues a session token. `identityFor` turns a session token back into that identity.

### 3. Ports, fakes, shared suites and adapters

`apps/api/src/households/`, `sessions/` and `ids/`

- **Ports** are plain object types written in domain terms:
  - `HouseholdsRepository` (`findByIdentity`, `create`, `updateMembers`):
    - `create` refuses an Identity that's already linked, so two setups racing still end in 409.
    - `updateMembers` writes only the values it names, of Members in that Household. It can't add, remove, reorder or relink a Member.
  - `SessionsRepository`
  - `IdentityVerifier`
  - `TokenGenerator`
  - `IdGenerator`
- **Fakes:**
  - The repository fakes are in-memory maps.
  - The fake identity verifier accepts only tokens a test registers.
  - The fake id and token generators count up predictably.
- **Shared suites:** each repository has one description of its behaviour. It runs against the fake in the fast suite and against Postgres through Testcontainers, so the two can't drift apart.
- **Adapters:**
  - The Postgres repositories are the only code that knows about SQL, through Kysely. Sessions store only a SHA-256 hash of the token.
  - The Apple verifier checks Apple's RS256 signature, issuer, audience and expiry with `jose`. A token at fault is `invalid-identity-token`; failing to reach Apple's keys throws.
  - `postgres/database.ts` holds the connection and the migrations. Migrations after `0002` are named by UTC time (`YYYYMMDDHHMM-slug`), and the migrator accepts one that lands after a later-named one has run, so tickets built in parallel can merge in either order.

### 4. HTTP routes and composition roots

`apps/api/src/http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`

- **Routes:**
  - `POST /sessions` signs in.
  - `GET`, `POST` and `PATCH /household` read, set up and edit the caller's Household. An edit naming a Member outside it gets 422.
  - One hook resolves the bearer token to an identity, and a missing or unknown token gets 401.
  - Each caller is rate-limited before any session check: 10 sign-ins a minute, 120 other requests. Callers are told apart by IP address. Behind a proxy, `KIN_TRUSTED_PROXIES` lists its addresses or CIDR ranges; only those may report a caller's address through `X-Forwarded-For` (none by default). An identity keeps at most 10 sessions, so signing in again ends the oldest.
  - An unexpected failure returns `{ "error": "internal" }`; its detail goes only to the server's log.
  - Bodies are parsed with the shared schemas, so bad input gets 400 before it reaches the shell.
- **Composition roots:** each one wires real or fake adapters into the shells.
  - `composeWithFakes` needs no database or Apple, and accepts `DEV_IDENTITY_TOKEN`.
  - `composeWithPostgres` connects, migrates, and verifies real Apple tokens for the audiences in `APPLE_AUDIENCES`.
- **`main.ts`** reads its environment through `composition/config.ts`, a pure function that refuses to start a misconfigured server:
  - `KIN_ADAPTERS` must be set (`fakes` or `postgres`), and fakes are refused in production.
  - The fakes server listens only on this computer unless `KIN_LISTEN_ON_NETWORK=1`.
  - Expo Go's shared Apple audience is refused unless `KIN_ALLOW_EXPO_GO=1`, and never in production.
  - `npm run dev -w apps/api` runs on fakes locally; `npm run dev:phone -w apps/api` opens it to the Wi-Fi for Expo Go.

### 5. The mobile app

`apps/mobile/src/`

The app uses the same pattern, with three outside capabilities.

- **Ports, each with an adapter and a fake:**
  - `KinApi`: HTTP, validated with the shared schemas
  - `AppleSignIn`: `expo-apple-authentication`, including Apple's own button
  - `SessionStore`: `expo-secure-store`, so the token sits in the Keychain
- **Composition:** `composition.ts` builds the real deps. `EXPO_PUBLIC_FAKE_SIGN_IN=1` swaps in a fake Apple sign-in that sends `DEV_IDENTITY_TOKEN`. `app/_layout.tsx` initialises i18n and renders `AppRoot` with those deps.
- **Session:** `session/core.ts` decides what follows each event (launch, a loaded Household, a save, a failed sign-in) and returns that decision as data. `SessionProvider` is its shell: it holds where the session stands (signed out, needs setup, ready, or unreachable), calls the ports, and carries out each decision.
- **Household screens:** setup and editing serve a couple: you plus one partner. `household/core.ts` turns the form into a one-other-Member setup or an id-keyed edit, and `youAndPartner` fails loudly on any Household it can't show as a couple.
- **Navigation:** `AppRoot` puts each group of screens behind a `Stack.Protected` guard: onboarding and sign-in when signed out, setup before the Household exists, home and editing after. The routes in `app/` are thin wrappers around the screens.
- **Tests:**
  - `AppRoot.test.tsx` renders the real routes with fakes for all three ports, and drives whole journeys such as onboarding → sign-in → setup → home.
  - `kin-api.shared-suite.ts` describes the API's behaviour once. It runs against the fake in the fast suite, and in the integration suite (`jest.integration.config.js`, plain Node) against the HTTP adapter talking to a freshly started API on fakes.
