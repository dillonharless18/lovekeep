# Lovekeep

A weekly meeting app for couples. Sit down together once a week, record the conversation, and Lovekeep gives you a summary, the things you agreed to do, reminders during the week, and next week's agenda.

**Status: in development.** The app runs end to end on a laptop with stand-in services. It is not deployed yet, and real speech-to-text and summaries are the next pieces to be wired in (Amazon Transcribe and Amazon Bedrock).

## What works today

- **A Household for two.** Sign in with Apple or Google, set up a Household, and invite your partner with a join code that they confirm from their own phone.
- **A Topic inbox.** Either of you adds things to talk about during the week. A Topic can be kept private until the next Meeting.
- **A Meeting schedule.** Weekly, every few weeks or monthly, in the Household's time zone, with calendar invites and a reminder before each Meeting.
- **Recording with consent.** Both partners agree before a recording is kept. The phone uploads it and tries again if the connection drops.
- **Processing.** A queued job turns a recording into a transcript, a summary and action items, with retries and a time limit. The transcriber and the summary model are stand-ins for now.
- **During the week.** Action items with owners, important dates, push reminders, and an agenda for the next Meeting that carries over what wasn't finished.
- **Your data.** Export everything, leave a Household, or delete it.

## How it's engineered

TypeScript from the phone to the database: a React Native app (Expo), a Fastify API with background jobs, and PostgreSQL.

- **Functional core, imperative shell.** Business rules are pure functions that take data and the current time and return decisions. A thin shell loads data, calls the core, and saves.
- **Ports and adapters.** Everything outside the process (database, audio storage, queue, push, email, speech-to-text, the summary model) sits behind a small interface the app owns. Only adapters import a vendor SDK or write SQL, so moving the cloud pieces from Azure to AWS, which is in progress, means writing new adapters and leaving the rules alone.
- **Hand-written fakes instead of mocks.** Every port has one fake. Ports that hold state have one shared test suite that runs against the fake in the fast tests and against the real adapter in the integration tests (PostgreSQL in Docker), so the fake can't drift from the real thing.
- **Expected failures are values.** "No consent yet" or "this join code isn't valid" come back as typed results, not exceptions. Every outside input is parsed with shared Zod schemas before it reaches the rules.
- **Tests.** About 4,300 unit tests and 700 integration tests. They test behaviour through each module's public functions.
- **Infrastructure as code.** Terraform for AWS in `infra/aws`: one small container on ECS Fargate behind API Gateway, RDS for PostgreSQL, S3 for recordings and SQS for the work queue.

The longer tour is in [docs/software-architecture.md](docs/software-architecture.md). The domain's vocabulary is in [GLOSSARY.md](GLOSSARY.md), and the rules every change follows are in [CLAUDE.md](CLAUDE.md).

## How it's built

Lovekeep is built with AI coding agents (Claude Code) under a process I designed and run:

1. Each change starts as a written ticket with acceptance criteria.
2. An agent builds it test-first on its own branch, in small pull requests.
3. Separate agents review it against the ticket, the repository's standards and a security checklist, and a separate arbiter rules on their findings.
4. Nothing merges until the full checks (typecheck, lint, unit and integration tests) pass on a fresh clone of the exact commit.
5. On a regular cadence, a cleanup pass looks for structure problems and fixes what it can prove.

I make the product decisions, choose the architecture and read what matters. Commits carry a co-author line where an agent wrote the code.

## Run it locally

You need Node 26 (see `.nvmrc`). No database or cloud account is needed: the API can run entirely on in-memory stand-ins.

```bash
npm ci

# The API with stand-in services, on http://localhost:3000
npm run dev -w apps/api

# The app, in another terminal, with stand-in Apple and Google sign-in
cd apps/mobile
EXPO_PUBLIC_FAKE_SIGN_IN=1 npx expo start
```

To use a phone on the same Wi-Fi, start the API with `npm run dev:phone -w apps/api` and Expo with `--lan`.

## Checks

```bash
npm run typecheck
npm run lint
npm test                   # unit tests
npm run test:integration   # needs Docker: PostgreSQL and storage run in containers
```

## Layout

| Path | What it holds |
|---|---|
| `apps/api` | The Fastify API, background jobs, PostgreSQL adapters and migrations |
| `apps/mobile` | The React Native app (Expo) |
| `packages/shared` | Types, validation schemas and rules used by both |
| `infra/aws` | Terraform for the AWS deployment |
| `infra/aws-tests` | Terraform for the bucket, queues and role the AWS adapters are tested against |
| `docs` | The architecture tour |

## Licence

No open-source licence yet: all rights reserved. You're welcome to read the code.
