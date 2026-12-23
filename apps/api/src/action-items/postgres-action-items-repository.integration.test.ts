import { ActionItemId } from "@kin/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { bookTheCabin, jordansErrand } from "../testing/action-items";
import { alexAndSam, alexId, jordanAndRiley, samId } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { describeActionItemsRepository } from "./action-items-repository.shared-suite";
import { actionItemsExportSection, actionItemsOwnerSubject } from "./household-data-subject";
import { makePostgresActionItemsRepository } from "./postgres-action-items-repository";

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

describeActionItemsRepository("Postgres", async (households) => {
  await storeHouseholds(db, households);
  return makePostgresActionItemsRepository(db);
});

const lookAtCabins = ActionItemId.parse("2a000000-0000-4000-8000-000000000001");
const callTheSitter = ActionItemId.parse("2a000000-0000-4000-8000-000000000002");

it("refuses an ActionItem whose owner is a Member of another Household", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);

  await expect(
    makePostgresActionItemsRepository(db).add(alexAndSam.id, { actionItem: jordansErrand, openAddedByHandAtMost: 1, addedByHandAtMost: 1 }),
  ).rejects.toThrow(/action_items_owner_fkey/);
});

it("goes with its Household when the Household is deleted", async () => {
  await storeHouseholds(db, [alexAndSam]);
  const repository = makePostgresActionItemsRepository(db);
  await repository.add(alexAndSam.id, { actionItem: bookTheCabin, openAddedByHandAtMost: 1, addedByHandAtMost: 1 });
  await repository.markDone(alexAndSam.id, { id: bookTheCabin.id, doneAt: bookTheCabin.addedAt }, "added-by-hand");
  await repository.chooseOwner(alexAndSam.id, { id: lookAtCabins, memberId: samId });
  expect(await repository.addedByHand(alexAndSam.id)).toHaveLength(1);
  expect(await repository.completions(alexAndSam.id)).toHaveLength(1);
  expect(await repository.chosenOwners(alexAndSam.id)).toHaveLength(1);

  await makePostgresHouseholdsRepository(db).deleteHousehold(alexAndSam.id);

  expect(await repository.addedByHand(alexAndSam.id)).toEqual([]);
  expect(await repository.completions(alexAndSam.id)).toEqual([]);
  expect(await repository.chosenOwners(alexAndSam.id)).toEqual([]);
});

it("refuses to choose an owner once the Household is deleted", async () => {
  await storeHouseholds(db, []);

  expect(await makePostgresActionItemsRepository(db).chooseOwner(alexAndSam.id, { id: lookAtCabins, memberId: samId })).toEqual({
    ok: false,
    error: "member-not-in-household",
  });
});

it("forgets the ownerships chosen for a Member who is removed, and keeps the others", async () => {
  await storeHouseholds(db, [alexAndSam]);
  const repository = makePostgresActionItemsRepository(db);
  await repository.chooseOwner(alexAndSam.id, { id: lookAtCabins, memberId: samId });
  await repository.chooseOwner(alexAndSam.id, { id: callTheSitter, memberId: alexId });

  await db.deleteFrom("members").where("id", "=", samId).execute();

  expect(await repository.chosenOwners(alexAndSam.id)).toEqual([{ id: callTheSitter, memberId: alexId }]);
});

it("leaves no completion behind when an ActionItem is marked done while it's being deleted", async () => {
  await storeHouseholds(db, [alexAndSam]);
  const repository = makePostgresActionItemsRepository(db);

  for (let raced = 0; raced < 50; raced += 1) {
    await repository.add(alexAndSam.id, { actionItem: bookTheCabin, openAddedByHandAtMost: 1, addedByHandAtMost: 1 });
    await Promise.all([
      repository.remove(alexAndSam.id, bookTheCabin.id),
      repository.markDone(alexAndSam.id, { id: bookTheCabin.id, doneAt: bookTheCabin.addedAt }, "added-by-hand"),
    ]);
    expect(await repository.completions(alexAndSam.id)).toEqual([]);
  }
});

describeHouseholdDataOwner(
  "ActionItems over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return actionItemsOwnerSubject({
      householdsRepository: makePostgresHouseholdsRepository(db),
      actionItemsRepository: makePostgresActionItemsRepository(db),
    });
  },
  actionItemsExportSection,
);
