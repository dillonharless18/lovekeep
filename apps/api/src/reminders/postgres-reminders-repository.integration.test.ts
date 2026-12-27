import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { ReminderId } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, alexId, alexIdentity, jordanAndRiley, rileyId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { storeHouseholds } from "../testing/postgres-households";
import type { Reminder } from "./core";
import { makeFakePushNotifier } from "./fake-push-notifier";
import { remindersExportSection, remindersOwnerSubject } from "./household-data-subject";
import { makePostgresRemindersRepository } from "./postgres-reminders-repository";
import { describeRemindersRepository, type UnreadablePart } from "./reminders-repository.shared-suite";
import { makeReminders } from "./shell";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

const unreadableColumn = {
  recipients: { member_ids: sql<string>`'"not a list"'::jsonb` },
  link: { opens: sql<string>`'{"kind":"party"}'::jsonb` },
} as const;

const storeUnreadable = async (reminder: Reminder, part: UnreadablePart) => {
  const saved = await makePostgresRemindersRepository(db).save(reminder);
  if (!saved.ok) throw new Error(saved.error);
  await db.updateTable("reminders").set(unreadableColumn[part]).where("id", "=", reminder.id).execute();
};

describeRemindersRepository("Postgres", async (households) => {
  const householdsRepository = await storeHouseholds(db, households);
  return {
    repository: makePostgresRemindersRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
    storeUnreadable,
  };
});

describe("dispatching due reminders over Postgres", () => {
  const dueAt = new Date("2026-11-21T17:00:00.000Z");
  const meetingSoon = { title: "Lovekeep", body: "Your meeting starts in an hour." };
  const opensASummary = { ...meetingSoon, opens: { kind: "summary", meetingId: firstMeetingId } } as const;
  const reminderFor = (id: string, household: Household, key: string): Reminder => ({
    id: ReminderId.parse(id),
    householdId: household.id,
    key,
    memberIds: household.members.map((member) => member.id),
    dueAt,
    notification: opensASummary,
  });

  const setUp = async () => {
    await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
    const remindersRepository = makePostgresRemindersRepository(db);
    const clock = makeFakeClock(dueAt);
    const pushNotifier = makeFakePushNotifier({ clock });
    const reminders = makeReminders({ remindersRepository, pushNotifier, idGenerator: makeFakeIdGenerator(), clock });
    return { reminders, pushNotifier, remindersRepository };
  };

  it("sends the readable ones across Households, drops a link it can't read, and gives up recipients it can't read for good", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp();
    const alexAndSams = reminderFor("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", alexAndSam, "meeting-soon");
    const jordanAndRileys = reminderFor("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", jordanAndRiley, "meeting-soon");
    const unreadableRecipients = reminderFor("3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f", jordanAndRiley, "important-date");
    await remindersRepository.save(jordanAndRileys);
    await storeUnreadable(alexAndSams, "link");
    await storeUnreadable(unreadableRecipients, "recipients");

    const report = await reminders.dispatchDue();
    const next = await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(rileyId)).toEqual([opensASummary]);
    expect(report.givenUp).toEqual([unreadableRecipients.id]);
    expect(next.givenUp).toEqual([]);
    expect(await remindersRepository.pending(dueAt, 10)).toEqual([]);
  });

  it("leaves a Household's export whole for what can be read", async () => {
    const { reminders } = await setUp();
    const linkUnreadable = reminderFor("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", alexAndSam, "meeting-soon");
    const recipientsUnreadable = reminderFor("3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f", alexAndSam, "important-date");
    await storeUnreadable(linkUnreadable, "link");
    await storeUnreadable(recipientsUnreadable, "recipients");

    expect(await reminders.householdData.exportHouseholdData(alexAndSam, alexIdentity)).toEqual([
      { key: "meeting-soon", memberIds: [alexId, samId], dueAt: dueAt.toISOString(), title: "Lovekeep", body: meetingSoon.body },
    ]);
  });

  it("reads a stored id Postgres holds but isn't an RFC 9562 uuid", async () => {
    const { reminders, pushNotifier } = await setUp();
    const notRfc9562 = "12345678-1234-1234-1234-123456789012";
    await db
      .insertInto("reminders")
      .values({
        id: notRfc9562,
        household_id: alexAndSam.id,
        key: "meeting-soon",
        member_ids: JSON.stringify([samId]),
        due_at: dueAt,
        title: meetingSoon.title,
        body: meetingSoon.body,
      })
      .execute();

    await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });
});

describeHouseholdDataOwner(
  "Reminders over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return remindersOwnerSubject({
      remindersRepository: makePostgresRemindersRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  remindersExportSection,
);
