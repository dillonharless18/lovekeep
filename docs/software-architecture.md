# Software architecture

A map of Kin's layers and a short tour of the code. The modules so far are Households, Sessions (sign-in), Topics (the Topic Inbox), Scheduling (the Meeting Schedule and its calendar invites), Meetings and Reminders. The rules behind the layers are in `CLAUDE.md`.

## Map

- **Shared types and rules:** `packages/shared/src/` → [`households.ts`, `household-export.ts`, `sessions.ts`, `topics.ts`, `meeting-schedule.ts`, `meeting-schedule-rules.ts`, `reminders.ts`, `result.ts`, `dates.ts`, `i18n.ts`]
- **Core:** `apps/api/src/` → [`households/core.ts`, `sessions/core.ts`, `topics/core.ts`, `scheduling/core.ts`, `scheduling/icalendar.ts`, `scheduling/invite-email.ts`, `meetings/core.ts`, `reminders/core.ts`], plus `apps/mobile/src/` → [`session/core.ts`, `household/core.ts`, `household-data/core.ts`, `topics/core.ts`, `schedule/core.ts`, `home/core.ts`]
- **Shell:** `apps/api/src/` → [`households/shell.ts`, `sessions/shell.ts`, `topics/shell.ts`, `scheduling/shell.ts`, `meetings/shell.ts`, `reminders/shell.ts`]
- **Ports:** `apps/api/src/` → [`households/ports.ts`, `sessions/ports.ts`, `topics/ports.ts`, `scheduling/ports.ts`, `meetings/ports.ts`, `reminders/ports.ts`, `ids/ports.ts`, `clock/ports.ts`], plus `apps/mobile/src/` → [`api/ports.ts`, `sign-in/ports.ts`, `session/ports.ts`, `household-data/ports.ts`]
- **Fakes:** a `fake-*` file beside every port, and a `*.shared-suite.ts` for each repository
- **Adapters:** `apps/api/src/` → [`households/postgres-households-repository.ts`, `sessions/postgres-sessions-repository.ts`, `topics/postgres-topics-repository.ts`, `scheduling/postgres-meeting-schedules-repository.ts`, `scheduling/azure-calendar-invite-sender.ts`, `meetings/postgres-meetings-repository.ts`, `reminders/postgres-reminders-repository.ts`, `reminders/expo-push-notifier.ts`, `sessions/apple-identity-verifier.ts`, `sessions/google-identity-verifier.ts`, `sessions/jwt-identity-verifier.ts`, `sessions/identity-verifier-by-provider.ts`, `sessions/crypto-token-generator.ts`, `ids/crypto-id-generator.ts`, `clock/system-clock.ts`, `postgres/`], plus `apps/mobile/src/` → [`api/http-kin-api.ts`, `sign-in/expo-apple-sign-in.tsx`, `sign-in/native-google-sign-in.tsx`, `sign-in/unavailable-sign-in.tsx`, `session/secure-session-store.ts`, `household-data/expo-export-sharer.ts`]
- **Entry points and composition roots:** `apps/api/src/` → [`http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`, `composition/household-data-owners.ts`], plus `apps/mobile/src/` → [`composition.ts`, `app/_layout.tsx`]
- **UI:** `apps/mobile/src/` → [`AppRoot.tsx`, `session/SessionProvider.tsx`, `onboarding/`, `sign-in/SignInScreen.tsx`, `household/`, `household-data/YourDataScreen.tsx`, `schedule/MeetingScheduleScreen.tsx`, `home/`, `topics/TopicInbox.tsx`, `app/`]

## Tour

### 1. Shared vocabulary

`packages/shared/src/households.ts`, `sessions.ts` and `result.ts`

Every layer imports from here, so these files define the terms the rest of the code uses.

- **Branded ids:** `HouseholdId` and `MemberId` are UUIDs that TypeScript won't accept as plain strings. The only way to get one is by parsing, so every id past the boundary has been validated.
- **`HouseholdView`** is what the API sends back: `{ id, language, timeZone, members }`. `timeZone` is the Household's IANA zone. `TimeZone` (`time-zones.ts`) accepts only the names in `time-zone-names.ts`, Apple's known zones plus UTC, and aliases for other spellings of the same zones, in any case, and returns the list's spelling; it calls no `Intl`, so the API on Node and the app on Hermes agree. The list keeps one spelling per zone, V8's where Apple lists it, and `npm run generate:time-zones -w @kin/shared` regenerates it on macOS. It holds two or more Members, in order, and exactly one of them is `you`. Each Member has a name, an optional email, `linked` (signed in on their own device) and `you` (the Member the viewer is). It holds no display text; the app's translation catalog builds strings like "Welcome, Alex & Sam".
- **`HouseholdSetup` and `HouseholdChanges`** are the setup and edit inputs, and they carry the name and email rules both sides validate with. A name needs at least one visible character and may not hold control, format or line-separator characters (line breaks, U+2028, bidi overrides), since names reach emails and calendar invites; the zero-width joiner inside emoji is allowed.
  - Setup takes `yourName`, an optional `yourEmail` (for your own calendar invite), one or more `otherMembers`, at most `MAX_MEMBERS` (10) in all, and the Household's `timeZone`: the app sends the phone's zone, and asks the person to fix the phone's date and time setting when Kin doesn't know it.
  - Changes name each Member by id, so an edit can reach any Member of the Household.
- **`HouseholdExport`** (`household-export.ts`) is the export document. Only the Household part has a fixed shape; each other module's section is any JSON under the module's name, so a new module doesn't change the schema.
- **`SignInRequest` and `SignInResponse`** cover sign-in with Apple or Google (`IdentityProvider`). `DEV_IDENTITY_TOKENS` holds the identity token the all-fakes backend accepts from each provider, for local development.
- **`Result`** is how expected failures such as `"household-not-set-up"` come back to the caller, as values instead of exceptions.
- **The Meeting Schedule** (`meeting-schedule.ts`): `MeetingCadence` is every N weeks (1–4) on a `Weekday`, or monthly on a `WeekOfMonth` (first to fourth, or last). A `MeetingScheduleSetting` adds a `LocalTime` (`HH:MM`) and an optional `startsOn`. It holds no zone: the schedule runs in the Household's `TimeZone` (a name on Kin's list in `time-zones.ts`, stored in the list's spelling, so `Asia/Saigon` becomes `Asia/Ho_Chi_Minh`, and `US/Eastern` and `+05:30` are refused). `MeetingRule` and `ChangedOccurrence` are the stored shapes, parsed by the Postgres adapter. An `OccurrenceChange` skips, moves or restores one Meeting. `MeetingScheduleView` lists the `upcoming` Meetings, skipped ones included.
- **Its rules** (`meeting-schedule-rules.ts`) are pure functions shared by the API and the app's fake API, so both follow one set: `setRecurrence`, `changeOccurrence`, `upcomingMeetings`, `nextMeeting`, and `instantOf` (local time to an instant: a time in the spring-forward gap moves later, one that happens twice is the earlier). Each rule takes the Household's zone as an argument. Meetings keep their local time across daylight saving because only the rule's local date and time are stored; the instant is worked out from the zone each time. A first Meeting (asked for or worked out), a changed one and a move must fall within `MAX_DAYS_AHEAD` (366) days, or the answer is `too-far-ahead`; dates are compared as day numbers, and every walk over dates is bounded. A new rule's first Meeting is the first matching day from today (or `startsOn`) that hasn't started. Saving a schedule's own cadence and time again, with no `startsOn`, keeps its rule as it is, first Meeting included. When a schedule is changed with no `startsOn`, the first Meeting also comes a whole new period after the latest Meeting that has already started: for every N weeks, its Monday-to-Sunday week is N, 2N, … weeks after that Meeting's week; for monthly, it is in a later month. That Meeting is the later of the old rule's own (looked for over the last 42 days, skips and moves ignored) and the one the old rule carries. Each new rule stores it as `lastStartedOn`, with or without `startsOn`, and has no such key when there is none, so the whole period holds through several changes made before the next Meeting.

### 2. Core and shell

`apps/api/src/households/core.ts` and `shell.ts`, and `sessions/core.ts` and `shell.ts`

- **Households core:**
  - `setUpHousehold` makes the signed-in user the linked first Member and every other Member unlinked, in the order given. It refuses if a Household already exists.
  - `updateHousehold` edits Members' names and emails. It refuses a change to a Member outside the Household (`member-not-in-household`), and a change to another linked Member's email (`email-owned-by-member`): a linked Member's email is theirs, and only they can change it. Sending that email back unchanged is allowed.
  - It returns the edited Household plus the writes: only the Members and values that differ from what it loaded, so an edit from a stale screen can't put back a value someone changed since.
  - `toHouseholdView` shapes the response.
  - `todayFor(household, now)` is the calendar date in the Household's time zone, for rules that work by the Household's day.
  - Ids come in as arguments, so the core stays pure.
- **Households shell:** `makeHouseholds(deps)` follows the load → core → save pattern. Every operation takes the signed-in identity, not a Household id, so it can only ever reach that person's own Household.
- **Sessions:** `signIn` asks the identity verifier who the Apple or Google token belongs to and issues a session token. `identityFor` turns a session token back into that identity.
- **Topics core** (`topics/core.ts`): the Topic Inbox's rules, for the Member who's looking.
  - A Private Topic is visible only to its author. For anyone else it doesn't exist: editing or removing it is `topic-not-found`, and it's left out of their inbox and their export. Ticket 08 shows it to every Member once the Meeting starts.
  - `addTopic` puts a Topic at the end. The inbox holds at most `MAX_OPEN_TOPICS` (100), counting every Topic, hidden or not; once a second Member is linked (v2), that lets a Member near the cap infer how many Topics are hidden from them. The repository checks the cap again as it stores (`TopicAddition.inboxHoldsAtMost`), so racing adds can't pass it together.
  - `editTopic` lets any Member edit the text of a Topic they see, and only its author change whether it's private (`not-topic-author`). It writes only what differs.
  - `reorderTopics` takes the order of exactly the Topics the viewer sees (else `order-out-of-date`). Hidden Topics keep their places in the Household's order.
- **Topics shell:** `makeTopics(deps)` finds the caller's Household through the Households repository's `findByIdentity`, and acts as the Member linked to the caller. Like Households, no operation takes a Household id.

### 2a. Scheduling and Meetings

`apps/api/src/scheduling/` and `meetings/`

- **Scheduling core:**
  - A `MeetingSchedule` is the Household's recurrence plus its calendar invite: a sequence number, the Members holding the invite, `upToDate`, whether the latest request went out, and `timeZone`, the zone the calendars hold the event in.
  - `invitesFor` plans what a change sends: one request to every Member with an email (same UID, next sequence, which the plan carries), and a cancel to anyone who held the invite but no longer has an email in the Household. It plans nothing (`unchanged`) only when all four hold: the invite is `upToDate`, the calendars hold it in the Household's zone, the recurrence is the saved one, and the recipients are the holders as whole lists, with every address (case-insensitive) and name pair as often in one as in the other.
  - `reservationFor` is the invite budget's rule: `INVITE_RECIPIENTS_PER_DAY` (20) recipients, request and cancel alike, in any rolling 24 hours. A recipient counts once reserved, before sending, and a failed send isn't refunded.
  - `afterInvitesSent` works out the schedule to save from what went out: the request's recipients hold the invite once it went out; otherwise only earlier holders who are still recipients do. A cancel is tried once, so holders are always among the latest recipients and no change stays over budget for good. Delivery is about the request alone: `sent`, `not-sent`, `no-recipients` or `over-budget`. For a plan that is `unchanged`, delivery is `unchanged`: nothing is sent or reserved, and the sequence and holders stay. The invite is `upToDate` after `sent` and `unchanged` only, and it takes the Household's zone only after `sent`, or for a new schedule.
    - A request that wasn't sent, or was over budget, leaves it false, so saving the same schedule again sends the request again.
    - A plan with no request leaves it false too, so a Household with no emails is told `no-recipients` on every save.
    - It records that the last request went out, not which recurrence was last sent: a send that timed out may still have been delivered, so only a later confirmed request makes the calendars known again.
  - `cancellationAfterHouseholdGone` takes back a request that went out to a Household deleted before the schedule could be saved.
  - `cancellationOnDeletion` is the cancel a deleted Household sends.
  - `icalendar.ts` writes Kin's own iCalendar: `METHOD:REQUEST` or `CANCEL`, a `VTIMEZONE` built from Intl's offsets, `DTSTART;TZID=…`, `RRULE:FREQ=WEEKLY;INTERVAL=N;BYDAY=…` or `FREQ=MONTHLY;BYDAY=1SU`/`-1FR`, `EXDATE` for skips, and a `RECURRENCE-ID` event per move. Lines are CRLF, escaped and folded at 75 octets.
  - `invite-email.ts` writes the email's subject and text from the catalog, with the next Meeting formatted for the Household's language and the Meeting Schedule's time zone.
- **Scheduling shell:** `makeScheduling(deps)`: `getScheduleFor`, `setScheduleFor`, `changeOccurrenceFor`. Each change plans the invites, reserves their recipients in the invite ledger, sends, then saves the schedule and reports the delivery. Over budget it sends nothing and still saves. If the save finds the Household gone (`household-gone`), it sends the cancel the core decides and answers `household-not-set-up`. Changes to single Meetings that the new rule still holds carry over.
- **Meetings:** `makeMeetings(deps).startUnscheduledMeetingFor` starts a Meeting in progress now, or joins the one already in progress, so two phones starting at once share one (a unique index in Postgres; the fake checks and adds in one step). After a write conflict the shell loads again and asks the core again, so the join is always the core's decision.
- Both modules find the Household through `HouseholdsRepository.findByIdentity` only, so neither can reach another Household.

### 2b. Reminders

`apps/api/src/reminders/`

Reminders owns every time-based notification, and is the only module that sends through the Push notifier. Other modules schedule through it; it follows whatever instants they give, so it assumes no cadence.

- **Core:**
  - `reminderFor` turns a request (a caller-chosen `key`, for the Household or one Member, a `dueAt` and the notification's `title` and `body`) into a `Reminder`. A Household reminder goes to every Member; one for a Member outside the Household is `member-not-in-household`. The caller writes the text from the catalog in the Household's language, and Reminders stores it as written.
  - `remindersDue(reminders, now)` decides what a dispatch does: a reminder whose `dueAt` has come is sent, unless it is more than six hours late, when it expires instead, so a dispatcher that was down doesn't send old reminders out of their time.
- **Shell:** `makeReminders(deps)`: `schedule(household, request)` (scheduling the same key again replaces the reminder), `cancel(household, key)`, and `dispatchDue()`, which loads up to `DUE_REMINDERS_PER_DISPATCH` (1,000) due reminders, asks the core, takes the expired ones, then takes and sends the due ones `REMINDERS_AT_ONCE` (5) at a time, so a reminder leaves the table just before it is sent; given an `AbortSignal` that has fired, it stops between batches and leaves the rest due. It also has `checkDeliveries(stopping)`, which hands the stop signal to `PushNotifier.checkDeliveries`. Tests move the fake Clock and call `dispatchDue` directly.
- **Timer:** `main.ts` calls `startDispatchingReminders` (`reminders/dispatch-timer.ts`) after the server listens: `dispatchDue` every `DISPATCH_INTERVAL_MS` (a minute), never two at once in one process. A dispatch that did anything logs only its report's counts, and a failed one is logged by its error's name only and tried again next time. After each dispatch, unless stopping, the same tick runs `reminders.checkDeliveries` in its own `try`, which logs only `Push receipt check failed: <error name>`, so a failed check never loses the report; shutdown waits for both. On `SIGTERM`, `main.ts` stops the timer, which ends the dispatch under way after its current batch, closes the server at the same time, and exits once both finish or after 20 seconds, inside Container Apps' 30-second grace period; a kill can lose at most one batch. It runs in the API process, so reminders go out only while at least one replica is running (Container Apps scales to zero when idle). Because `take` hands each reminder out once, several replicas can dispatch together. The deployment must keep `minReplicas: 1` until dispatch moves to a timer-triggered Function (ticket 11a).
- **Ports:**
  - `RemindersRepository` (`save`, which answers `household-gone` when the Household no longer exists, `cancel`, `pending(dueBy, limit)`, `take`, `allFor`, `deleteFor`), with a shared suite. `pending` hands out at most `limit` due reminders, soonest first, so a backlog drains over several dispatches and `take` stays far under Postgres's 65,535 bind parameters. `take` removes and hands out each reminder only once, so two dispatches at once send it once; a reminder is sent at most once, never retried.
    - Postgres (`reminders/postgres-reminders-repository.ts`): one `reminders` table, unique on `(household_id, key)` so saving a key again is an upsert. `take` is one `delete … returning`, so a row deleted by one dispatch isn't returned to another. The Household reference cascades, as a backstop.
  - `PushNotifier`: `send(memberId, notification)` answers `sent`, `no-devices` or `not-sent`. The fake keeps an inbox per Member and can be told a Member has no devices or can't be reached. `checkDeliveries(stopping?)` follows up on earlier sends. The fake takes the Clock and can also be told a Member uninstalled the app (`uninstallsApp`: sends still count as `sent` until a check at least 15 minutes later finds no devices) or that checks fail (`failsDeliveryChecks`); it checks nothing once stopping.
    - Expo (`reminders/expo-push-notifier.ts`) notes the send's start time, looks up the Member's Device tokens through `DeviceTokensRepository.tokensOf` (with a 5-second limit) and posts one message per device to Expo's push service (`https://exp.host/--/api/v2/push/send`), at most 100 a request, with an Expo access token as a bearer token when it has one. Expo accepting it for at least one device is `sent`. It follows no redirect. A failed device lookup, a refusal for every device, an error status, an unreadable answer, a failed connection or 15 seconds without an answer (one `AbortSignal.timeout` per request) is `not-sent`, and the log gets only the error code, never a token or the text. The response is parsed with Zod, and a ticket count that doesn't match the messages is `unreadable-response`. A Device whose ticket says `DeviceNotRegistered` is forgotten through `DeviceTokensRepository.forget`, decided in core by `afterPush`: one conditional `delete` removes it only while the Member pushed for still holds it under a registration from at or before the send's start, so a Device registered again or moved meanwhile stays. Both times are read from API clocks, never Postgres's: the registration's from the process that served the registering request, the send's start from the process that pushes. When those two clocks differ, the comparison is off by that skew: a Device registered again within the skew after a send began is still forgotten if Expo refused it on that push, and that phone then gets no reminders, with no error, until the app registers it again; and a dead Device registered within the skew before a send is kept for one more push. Every accepted ticket becomes an awaited Push receipt in `push_receipts` through `DeviceTokensRepository.awaitReceipts` (receipt id, token, Member, the send's start), stored only while that Member still holds the Device under a registration from at or before the send. Forgetting and awaiting run in parallel, each guarded on its own (`Devices not forgotten: …`, `Push receipts not awaited: …`), and neither changes the delivery. `checkDeliveries(stopping)` loads up to 1,000 receipts at least 15 minutes old (`awaitingReceipts(sentBy, limit)`), settles those older than 24 hours (which Expo no longer keeps) before asking anything, and asks `https://exp.host/--/api/v2/push/getReceipts` for the rest under the same time limit and the stop signal. It forgets Devices whose receipt says `DeviceNotRegistered` through the same conditional `forget` and settles every receipt Expo answered through `settleReceipts`; the rest stay awaited. Any other receipt error is settled and logged once a check by code only (`Push receipt errors: <codes>`), for the asked receipts alone, with a code that isn't 1 to 64 letters logged as `failed`, so a broken APNs or FCM credential shows in the logs. A backlog of more than 1,000 receipts that Expo leaves unanswered holds newer ones back until those expire, at most 24 hours; v1's volume is far below it. Decisions (`receiptsToCheck`, `receiptsAnswered`) are core functions. A stop ends the check quietly, and a failure logs `Push receipts not checked: <code>`. Receipts leave with their Device, their Member or their Household, and are not exported. It's tested offline over a stand-in `fetch` that plays the service.
- **Household data:** the `reminders` section lists the reminders that include the asking Member (`remindersIncluding`), each with its key, Members, time and text, soonest first. A reminder for one Member is private to them (`privateEntries: "kept"`), so another Member's export leaves it out. No reminder may carry Private Topic content.

### 3. Ports, fakes, shared suites and adapters

`apps/api/src/households/`, `sessions/`, `ids/` and `clock/`

- **Ports** are plain object types written in domain terms:
  - `HouseholdsRepository` (`findByIdentity`, `create`, `updateMembers`, `deleteHousehold`):
    - `create` refuses an Identity that's already linked, so two setups racing still end in 409.
    - `updateMembers` writes only the values it names, of Members in that Household. It can't add, remove, reorder or relink a Member.
    - `deleteHousehold` removes the Household and its Members for real, and does nothing if they're already gone.
  - `HouseholdDataOwner`: another module's part in deleting and exporting a Household (section 6). Its fake keeps one value per Household and can be told to fail. Its contract is one shared suite that every owner runs.
  - `SessionsRepository` (`save`, `findIdentity`, `keepNewest`, `endSessionsOf`)
  - `TopicsRepository` (`topicsOf`, `add`, `update`, `setPositions`, `remove`, `deleteHouseholdTopics`): every operation names the Household and reaches only its Topics. `topicsOf` returns all of them, Private Topics included; the core decides who sees what.
    - `add` stores a Topic only while the inbox has room. Postgres locks the Household's row `FOR NO KEY UPDATE` between the count and the insert, which makes racing adds take turns without blocking foreign-key checks.
    - `update` and `remove` take the viewer, and write only if the viewer can still see the Topic. So a Topic its author made private after an edit loaded it stays as it is. Each reports whether a row `matched` or `missed`, and the core turns a miss into `topic-not-found` (`afterTopicEdited`, `afterTopicRemoved`).
    - The table keys a Topic's author to a Member of the Topic's own Household: `(household_id, author_member_id)` references `members (household_id, id)`.
  - `IdentityVerifier`
  - `TokenGenerator`
  - `IdGenerator`: Household, Member and Topic ids
  - `Clock`: the current time. The fake stands still at the time a test sets.
  - `MeetingSchedulesRepository` (`find`, `save`, which answers `household-gone` when the Household no longer exists, and `deleteFor`, which hands back what it deleted when it can still read it, and deletes even a row it can't) and `MeetingsRepository` (`inProgressFor`, `add`, `allFor`, `deleteFor`), each with a shared suite.
  - `InviteSendLedger`: `reserve(identity, reservation)` is one atomic step per identity. It hands the identity's sends since the window opened to the core's decision and records the new send only if allowed, so two changes at once can't both pass. The Postgres adapter does this in one transaction under `pg_advisory_xact_lock`, keyed by an HMAC-SHA256 of the identity under the server secret `KIN_INVITE_LEDGER_KEY`, and prunes rows older than 24 hours on each reservation; the fake uses a promise lock. One shared suite runs on both, with the two-at-once case. **The ledger is not Household data:** the `invite_sends` table holds only the hash, the time and a recipient count, is neither exported nor deleted with the Household. Rows older than 24 hours are pruned on each reservation; no timer runs. If it went with the Household, deleting and setting up again would reset the budget.
  - `CalendarInviteSender`: `send(invite)` answers `not-sent` when the invite couldn't go out. Its fake holds each email address's calendar the way a calendar app does: a request adds or replaces the event with that UID, a cancel removes it, and an older sequence changes nothing. It can also be told to fail, stall or break.
- **Fakes:**
  - The repository fakes are in-memory maps.
  - The fake identity verifier accepts only tokens a test registers.
  - The fake id and token generators count up predictably.
- **Shared suites:** each repository has one description of its behaviour. It runs against the fake in the fast suite and against Postgres through Testcontainers, so the two can't drift apart.
- **Adapters:**
  - The Postgres repositories are the only code that knows about SQL, through Kysely. Sessions store only a SHA-256 hash of the token.
  - The identity verifiers check a provider's RS256 signature, issuer, audience and expiry with `jose` (`jwt-identity-verifier.ts`). A token at fault is `invalid-identity-token`; failing to reach the provider's keys throws.
    - Apple: issuer `https://appleid.apple.com`, audiences from `APPLE_AUDIENCES` (the app's bundle id).
    - Google: issuer `https://accounts.google.com` or `accounts.google.com`, audiences from `GOOGLE_AUDIENCES` (Kin's Google OAuth client IDs). The identity is the token's `sub`, never its email.
    - `makeIdentityVerifierByProvider` checks each token by the rules of the provider it claims, so one provider's token can't pass as another's.
  - The Azure calendar invite sender sends one email to all an invite's recipients through Azure Communication Services Email (`@azure/communication-email`), with the `.ics` attached as `text/calendar` and engagement tracking off. A failure the service reports, or a send that hasn't settled in 15 seconds, is `not-sent`; the log gets only the service's error code. ORGANIZER's name comes from the catalog. It's tested offline: the real SDK runs over a stand-in HTTP client that plays the service.
  - `households.time_zone` came with migration `202611211600-household-time-zone`, which gave each existing Household its Meeting Schedule's zone, and UTC to one with no schedule.
  - `meeting_schedules.invite_time_zone` came with `202611211610-invite-time-zone`. It first gives every Household that has a schedule its schedule's stored zone, so where the two differed the schedule's wins and no Meeting moves, then fills the column from each stored rule's zone, so no existing invite counts as changed. The adapter still writes that zone into the stored rule's `timeZone` key, for a rollback to code that reads it there.
  - `postgres/database.ts` holds the connection and the migrations. Migrations after `0002` are named by UTC time (`YYYYMMDDHHMM-slug`), and the migrator accepts one that lands after a later-named one has run, so tickets built in parallel can merge in either order.

### 4. HTTP routes and composition roots

`apps/api/src/http/server.ts`, `main.ts`, `composition/fakes.ts`, `composition/postgres.ts`

- **Routes:**
  - `POST /sessions` signs in.
  - `GET`, `POST` and `PATCH /household` read, set up and edit the caller's Household. An edit naming a Member outside it gets 422.
  - `DELETE /household` deletes it and everything in it (204), and `GET /household/export` returns the export, at most 5 times a minute per person. Both answer 404 before setup. See section 6.
  - `GET /topics` and `POST /topics` list and add Topics; `PATCH` and `DELETE /topics/:id` edit and remove one; `PUT /topics/order` reorders. Before setup they answer 404 `household-not-set-up`, and a Topic the caller can't see 404 `topic-not-found`, so the app reads which from the body. A full inbox or an out-of-date order gets 409, and changing whether another Member's Topic is private 403.
  - `GET` and `PUT /meeting-schedule` read and set the schedule; `PUT /meeting-schedule/occurrences/:date` skips, moves or restores one Meeting (422 for a date the schedule holds no Meeting on, one that's over, a move into the past, or too many changes). 404 is `household-not-set-up` or `no-meeting-schedule`, named in the body.
  - `POST /meetings` starts an unscheduled Meeting (201), or answers the one in progress (200).
  - One hook resolves the bearer token to an identity, and a missing or unknown token gets 401.
  - Each caller is rate-limited before any session check: 10 sign-ins a minute, 120 other requests. Callers are told apart by IP address. Behind a proxy, `KIN_TRUSTED_PROXIES` lists its addresses or CIDR ranges; only those may report a caller's address through `X-Forwarded-For` (none by default). An identity keeps at most 10 sessions, so signing in again ends the oldest.
  - An unexpected failure returns `{ "error": "internal" }`; its detail goes only to the server's log.
  - Bodies are parsed with the shared schemas, so bad input gets 400 before it reaches the shell.
- **Composition roots:** each one wires real or fake adapters into the shells.
  - `composeWithFakes` needs no database, Apple or Google, and accepts `DEV_IDENTITY_TOKENS`.
  - `composeWithPostgres` connects, migrates, and verifies real Apple and Google tokens for the audiences in `APPLE_AUDIENCES` and `GOOGLE_AUDIENCES`, sends calendar invites through Azure, and pushes through Expo with `EXPO_ACCESS_TOKEN`, which production requires.
  - Each root also returns the Reminders module, whose dispatch timer `main.ts` starts (`composition/composition.ts`).
- **`main.ts`** reads its environment through `composition/config.ts`, a pure function that refuses to start a misconfigured server:
  - `KIN_ADAPTERS` must be set (`fakes` or `postgres`), and fakes are refused in production.
  - The fakes server listens only on this computer unless `KIN_LISTEN_ON_NETWORK=1`.
  - Expo Go's shared Apple audience is refused unless `KIN_ALLOW_EXPO_GO=1`, and never in production.
  - `GOOGLE_AUDIENCES` may list only Google OAuth client IDs. Unset, Google sign-in is off and every Google token is refused, in production as in development.
  - Postgres needs `AZURE_COMMUNICATION_CONNECTION_STRING` (`endpoint=https://…;accesskey=…`, https only, never repeated in an error) and `KIN_INVITE_SENDER_ADDRESS`, and `KIN_INVITE_LEDGER_KEY` (at least 32 bytes, never repeated in an error). Azure's managed test domain (`*.azurecomm.net`) is refused in production.
  - `npm run dev -w apps/api` runs on fakes locally; `npm run dev:phone -w apps/api` opens it to the Wi-Fi for Expo Go.

### 5. The mobile app

`apps/mobile/src/`

The app uses the same pattern, with four outside capabilities.

- **Ports, each with an adapter and a fake:**
  - `KinApi`: HTTP, validated with the shared schemas
  - `ProviderSignIn`, one per identity provider in `deps.signInWith`, each including the provider's own button:
    - Apple: `expo-apple-authentication`
    - Google: `@react-native-google-signin/google-signin`, Google's native SDK. It can't run in Expo Go, so it's offered only in a development or production build for iOS with `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` set; elsewhere Google is `unavailableSignIn`. `app.config.ts` adds the library's config plugin (the reversed iOS client ID as URL scheme) only when that client ID is set.
  - `SessionStore`: `expo-secure-store`, so the token sits in the Keychain
  - `ExportSharer`: `expo-file-system` and `expo-sharing`, which hand the export to the share sheet, and `clearLeftovers`, which removes any copy an earlier share left in the cache. The fake keeps the files it was handed and the copies still on the device. The adapter is tested over in-memory stand-ins for both Expo modules (`household-data/in-memory-expo-modules.ts`).
- **Composition:** `composition.ts` builds the real deps. `EXPO_PUBLIC_FAKE_SIGN_IN=1` swaps in fake Apple and Google sign-ins that send `DEV_IDENTITY_TOKENS`. `app/_layout.tsx` initialises i18n and renders `AppRoot` with those deps.
- **Sign-in screen:** `sign-in/core.ts` decides which buttons to offer: the available providers with Apple first (Apple's rule that its button be no less prominent), Google never without Apple (App Store guideline 4.8), or a message when nothing can be offered. A provider whose availability check fails counts as unavailable.
- **Session:** `session/core.ts` decides what follows each event (launch, a loaded Household, a save, a deletion, a failed export, a failed sign-in with either provider) and returns that decision as data. `SessionProvider` is its shell: it holds where the session stands (signed out, needs setup, ready, or unreachable), calls the ports, and carries out each decision.
- **Household screens:** setup and editing serve a couple: you plus one partner. `household/core.ts` turns the form into a one-other-Member setup or an id-keyed edit, and `youAndPartner` fails loudly on any Household it can't show as a couple.
- **Navigation:** `AppRoot` puts each group of screens behind a `Stack.Protected` guard: onboarding and sign-in when signed out, setup before the Household exists, home and editing after. The routes in `app/` are thin wrappers around the screens.
- **Tests:**
  - `AppRoot.test.tsx` renders the real routes with fakes for all three ports, and drives whole journeys such as onboarding → sign-in → setup → home.
  - `kin-api.shared-suite.ts` describes the API's behaviour once. It runs against the fake in the fast suite, and in the integration suite (`jest.integration.config.js`, plain Node) against the HTTP adapter talking to a freshly started API on fakes.
- **Topic Inbox:** `topics/TopicInbox.tsx` on the home screen, with `topics/useTopicInbox.ts` as its shell.
  - Quick-add is a text field, a "Make it private" switch and Add. Each Topic moves up or down a place, is edited in place (the private switch only on your own), or removed.
  - `topics/core.ts` checks what was typed (`topicFrom`), decides who gets the private switch (`canChangePrivacy`), works out the new order, and decides what follows a failed load or call. The options are: stay and say why (unreachable, inbox full), offer to load again, reload an inbox that changed since it loaded, or ask the session to `recheck` when the session or Household is gone. The hook carries out each decision in one place.
  - The `KinApi` port has the five Topic calls, in the fake, the HTTP adapter and the shared suite. The app leaves out `not-topic-author` until v2's partner invite brings another linked Member, as it does `email-owned-by-member`.
- **Meeting Schedule:** `schedule/MeetingScheduleScreen.tsx` at `/schedule`, linked from home. A form sets how often, the week of the month for monthly, the weekday and the time, which hold in the Household's time zone (set at setup from the phone's, `Deps.deviceTimeZone`, from `expo-localization`). The upcoming Meetings each offer skip and move, or put back. `schedule/core.ts` turns the form into a setting, describes the recurrence in words (weekday and time from Intl), and turns each result into what the screen shows (`screenAfterLoading`, `afterScheduleChanged`). Accessibility labels read "Skip the meeting on {{when}}" from the catalog. The screen's calls go through the session's `call`, which signs out on a lost session and checks again on a lost Household (`afterSignedInCallFailed`); every other result goes back to the screen.
- **Home** starts an unscheduled Meeting with "Start a meeting now"; `home/core.ts` (`afterMeetingStarted`) decides what it shows.
- **Your data:** `household-data/YourDataScreen.tsx` at `/your-data`, linked from home.
  - Export fetches the document and hands it to `ExportSharer`, whose adapter writes it to the cache with `expo-file-system`, opens the share sheet with `expo-sharing`, then deletes the file. `household-data/core.ts` names the file `kin-export-YYYY-MM-DD.json`, and recognises it from the same parts. A rate-limited export tells the person to wait a minute.
  - Delete asks on the same screen first (not an `Alert`, so tests drive it without mocks). The session core's `afterHouseholdDeleted` then signs the phone out, back to onboarding, and signing out clears any export left in the cache.

### 6. Deleting and exporting a Household

`apps/api/src/households/ports.ts` (`HouseholdDataOwner`, `HouseholdAccessOwner`, `HouseholdDataOwners`), `households/core.ts` (`householdDeletionFor`), `households/shell.ts`, `households/household-data-owner.shared-suite.ts`, `composition/household-data-owners.ts`

Every record belongs to one Household, so "delete the account" and "export our data" both mean "everything every module keeps for this Household".

- **The plug-in point:** each module that keeps Household data hands Households a `HouseholdDataOwner`:
  - `module`: the module's name, which also names its export section.
  - `deleteHouseholdData(household)`: deletes, for real, everything the module keeps for the Household: rows, blobs, scheduled reminders. It must do nothing when there's nothing left, because a failed deletion is retried.
  - `exportHouseholdData(household, viewer)`: the module's section, any JSON, for the Member who asked (`viewer`). It leaves out whatever is private to another Member, such as their Private Topics. Optional, for data that isn't the Household's to keep (Sessions leaves it out: its rows are token hashes).
- **Deletion order:** `deleteHouseholdFor(identity)` loads the Household once, then deletes in three steps. `composition/household-data-owners.ts` lists the owners in two groups around the Household:
  1. `beforeHousehold`, in list order: every module holding the Household's data (Reminders, Topics, Meeting Schedule and the rest).
  2. the Household and its Members.
  3. `afterHousehold`: Sessions, a `HouseholdAccessOwner`, ending the access of the identities the core's `householdDeletionFor` names. With a Household, those are all its linked Members.

  Until step 2 the Household can still be found, and until step 3 the caller is still signed in. So if any step before the last fails, the same session asks again and finishes the job. If ending sessions itself fails, the Household is already gone. A retry then finds no Household, so `householdDeletionFor` ends the caller's own sessions and still answers `household-not-set-up`. A retry can't end other Members' sessions, because nothing links them to the caller once the Household is gone, so only the first attempt ends those. There's no cross-module transaction.
- **Export:** `exportHouseholdFor(identity)` builds `HouseholdExport`: `{ exportedAt, household: { id, language, timeZone, members }, sections: { <module>: … } }`. Members carry `linked` but not their Apple identity.
- **Topics** follows Reminders in `beforeHousehold`: deleting removes every Topic of the Household, and its export section is the asking Member's inbox, each Topic with its author and `addedAt`.
- **Reminders** is first in `beforeHousehold`, so nothing is pushed to a Household while it is being deleted. Its section lists the reminders that include the asking Member.
- **Scheduling and Meetings** follow: Scheduling (`meetingSchedule`, its section the schedule or `null`) and Meetings (`meetings`, a list) in `beforeHousehold`. Scheduling's deletion deletes the schedule, then, without waiting, reserves and sends a cancel so the Meetings leave the calendars too. The cancel counts against the same budget (keyed by the Household's first linked Member, which `cancellationOnDeletion` decides), and one that is over budget, fails, stalls or throws can't delay or fail the deletion; a thrown error is logged by its code only. Both tables reference `households` with `on delete cascade`, a backstop for a schedule or Meeting written while the Household was being deleted.
- **Sessions** runs last, in `afterHousehold`. Ending access there ends every session of every linked Member, on every device, so the old session token gets 401 afterwards. A delete that finds no Household ends the caller's own sessions too.
- **The contract:** `describeHouseholdDataOwner` in `households/household-data-owner.shared-suite.ts` describes what every owner must do: keep nothing for a deleted Household while leaving others alone, and delete again without complaint. Its third argument says whether the owner writes an export section (`{ empty }`) or not (`"none"`). The export cases (only that Household's data, empty after deletion) run only for an owner with a section; for one without, the suite checks it has none. Every subject says whether the owner keeps entries private to one Member (`privateEntries: "kept"` with `keepPrivateDataFor`, or `"none"`). For an owner that keeps them, the deletion cases store private entries too, and the suite checks that another Member's export leaves them out and the author's keeps them. For one that doesn't, the two privacy cases are reported as skipped and the suite can't check that declaration, so whoever reviews a new `HouseholdDataOwner` that declares `privateEntries: "none"` confirms the module really keeps nothing private to one Member. It runs against the fake owner, Sessions and Topics, each over its fake (`sessions/household-data.test.ts`, `topics/household-data.test.ts`) and over Postgres (`sessions/postgres-sessions-repository.integration.test.ts`, `topics/postgres-topics-repository.integration.test.ts`). The Scheduling and Meetings owners run it the same way, each through one subject builder (`<module>/household-data-subject.ts`).
- **Export rate limit:** each person may export `EXPORTS_PER_MINUTE` (5, in the shared package) times a minute, on top of the 120 requests every signed-in caller gets.

**Adding a module (Topics, Meeting Schedule, …):**

1. Give its repository port a "delete everything for a Household" operation, and cover it in the repository's shared suite, so the fake and Postgres both honour it. Make it idempotent.
2. If it has data to export, give the repository a way to load all of it for a Household, and decide the section's shape. Its shared-suite cases cover that too.
3. Return a `householdData: HouseholdDataOwner` from the module's `makeX(deps)`, the way `makeSessions` does.
4. Run `describeHouseholdDataOwner` against that owner twice: over the repository's fake in the fast suite, and over its Postgres adapter in the integration suite. Sessions does this with one subject builder (`sessions/household-data-subject.ts`) used by both. Pass `{ empty: … }` with the section a Household with nothing kept exports, such as `[]`. Set the subject's `privateEntries`: if the module keeps anything private to one Member, `"kept"` with `keepPrivateDataFor`, and the suite checks that it's deleted and that no other Member's export holds it. Topics (`topics/household-data-subject.ts`) is an example.
5. Add the module to `DataOwningModules`, and its owner to `beforeHousehold` in `composition/household-data-owners.ts`. Only a module that controls access, as Sessions does, goes in `afterHousehold`. TypeScript then makes both composition roots (and the server tests) pass the module, so no root can leave its data behind.
6. Show it end to end in `http/server.test.ts`, which wires the real owners through `householdDataOwners`: after `DELETE /household` the module's data is gone, and `GET /household/export` holds its section.

Nothing in `households/` changes for a new module, neither its code nor its tests. Ticket 05 extended the contract suite once, as its ticket asked, so that every later owner is checked for privacy too.

If its tables reference `households`, still delete through the repository: the cascade must work whatever database sits underneath, and blobs and queued work have no foreign keys.

