# Lovekeep

A weekly meeting app for couples. The core loop: record a meeting, get a summary and memories, receive reminders, and see next week's agenda. TypeScript runs end to end:
- a React Native + Expo app
- a Fastify API and Azure Functions on Node
- PostgreSQL

Domain terms live in `GLOSSARY.md`. Read it before naming anything, and use its terms: Household, Member, Meeting, Topic, Agenda, Carryover, Memory, Resurfacing, ImportantDate, Entitlement and so on. Specs and tickets live in `local_documentation/<feature>/`, which is gitignored.

## Architecture: functional core, imperative shell

Lovekeep uses a light functional style: plain TypeScript functions, readonly data types and discriminated unions. No functional-programming library is used. Each module (Households, Topics, Meetings, Memory, Reminders, …) has four layers, and the mobile app follows the same layers: its React providers and screens are shell, and the decisions they act on (what follows a sign-in, a failed request or a save) are core functions.

- **Core:** pure functions that take data and return data. Every business rule lives here.
  - It receives the current time as a `now` argument and the records it needs as arguments.
  - It returns decisions as data, for example "these Memories are due" or "schedule these reminders".
  - It imports only other core code and shared types.
- **Shell:** the module's public operations. Each one has the same shape:
  1. load data through ports
  2. call the core
  3. save and notify through ports
  Shell functions only sequence these steps. When a shell function grows an `if` about business meaning, move that decision into the core.
- **Ports:** types Lovekeep owns that describe an outside capability in domain terms, written as a plain object type of functions. Examples: `TopicsRepository`, `Transcriber`, `PushNotifier`, `Clock`.
- **Adapters:** implement a port against a real service (Postgres, Azure Speech, Expo push, RevenueCat). Adapters are the only code that imports vendor SDKs or SQL.

The rules:

- **Dependency rule:** dependencies point inward. HTTP routes, Azure Functions and adapters depend on the shell; the shell depends on the core and on port types; the core depends only on itself.
- **Injection:** the shell receives its ports as arguments, through a `deps` parameter or a `makeX(deps)` factory that returns the module's operations.
- **Composition roots:** each entry point wires real adapters in one composition root. Those entry points are the API server, each Azure Function, and the all-fakes configuration used for local development and the end-to-end smoke test.
- **Immutable data:** return new values rather than updating in place.
- **Expected failures:** return a typed `Result` (ok, or an error with a reason) for outcomes a caller handles, such as "consent missing" or "no Entitlement". Throw only for bugs and unexpected infrastructure failures.
- **Boundary validation:** parse every outside input with the shared Zod schemas before it reaches the shell. That covers HTTP bodies, webhooks and LLM output. Core code then trusts its types.
- **User-facing text:** read every user-facing string from the translation catalog, and format dates and times for the user's locale.

## Comments

Don't write comments. Names, types, small functions and test names carry the meaning. A comment is allowed only when it records a why that the code can't express and a careful reader would otherwise get wrong:

- a workaround for a vendor or platform quirk, such as "jest-expo replaces fetch even in a node environment"
- an outside rule the code obeys, with its source, such as Apple's App Review guideline 4.8 or RFC 5545
- a security reason a line must not be simplified away

Keep such a comment to that reason. The one-line justification a mock needs (see Testing) is also allowed, as are `eslint-disable` and `@ts-expect-error` directives with their reasons.

Never write any of these comments:

- one that restates what the code does
- a doc comment that repeats a name or signature
- a section banner
- a narration of steps
- history, such as "used to…" or "ticket 05 added…"
- a TODO, which belongs in a ticket

When a comment seems needed to explain what code means, rename or extract instead.

## Testing

Test behaviour through each module's public functions: its core functions and its shell operations. Leave private helpers to be covered through them.

- **Core tests:** pass plain data in and assert on the returned value. These need no fakes and no setup.
- **Shell tests:** wire the module with fakes for its ports, call the operation, then assert on what came back and on fake state. For example, "Member B's inbox holds the reminder" or "the audio store no longer has the audio". Assert on state, not on which calls were made.
- **Real modules:** when one module uses another, tests use the real module. Fakes stand in only for ports.
- **Fakes:**
  - Every port has exactly one hand-written fake, kept beside the port. These replace a mocking library.
  - Ports with state (repositories, the audio store, the work queue) have one shared test suite. It runs against the fake in the fast suite, and against the real adapter in integration tests (Postgres via Testcontainers, Blob Storage via Azurite).
  - When an adapter's behaviour changes, change the shared suite, the adapter and the fake together.
- **Mocks** are allowed only when the calls themselves are the behaviour under test and no state can show it. Write a one-line justification in the test.

## Tooling notes

- **TypeScript is pinned to 6.0** in the root `overrides`. Expo SDK 58 pins it, and typescript-eslint needs TypeScript's JavaScript API, which TypeScript 7 doesn't ship.
- **React is pinned** in the root `overrides` to the version the Expo SDK pins, so the workspace holds a single copy. A second copy breaks hooks in tests.
- **Adding Expo packages:** run `EXPO_OFFLINE=1 npx expo install <pkg>` from `apps/mobile`.
  - The developer's npm config only installs releases at least 7 days old.
  - Offline mode takes versions from the installed SDK's list, which that window allows.
- **Real-service tests run on demand.** `npm run test:services` runs `*.service.test.ts` against Expo's live push service, apart from `npm test` and CI. It sends `EXPO_ACCESS_TOKEN` when set; the registered-device case runs only with `LOVEKEEP_EXPO_TEST_DEVICE_TOKEN`, a real device's token kept in the environment, never in the repo or a log.
- **Integration tests need Docker.** The suite prefers the current macOS user's own Docker Desktop socket, because `/var/run/docker.sock` may belong to another user.

## Agent skills

### Issue tracker

Local markdown under `local_documentation/<feature>/` (gitignored): a spec plus one file per ticket. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary, recorded as a `Status:` line in each ticket file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
