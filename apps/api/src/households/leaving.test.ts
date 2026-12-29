import { DeviceToken } from "@lovekeep/shared";
import { expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeExpoPushNotifier } from "../reminders/expo-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { householdAccessOnFakes } from "../testing/household-access";
import { alexAndSamLinked, alexId, samId, samIdentity } from "../testing/households";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeHouseholds } from "./shell";

it("sends a reminder scheduled before someone left only to the one who stays", async () => {
  const clock = makeFakeClock(new Date("2026-12-24T18:00:00.000Z"));
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSamLinked]);
  const deviceTokensRepository = makeFakeDeviceTokensRepository({ householdsRepository });
  const pushedTo: string[] = [];
  const reminders = makeReminders({
    remindersRepository: makeFakeRemindersRepository(),
    pushNotifier: makeExpoPushNotifier({
      deviceTokens: deviceTokensRepository,
      clock,
      fetch: async (_url, init) => {
        const messages = JSON.parse(String(init?.body)) as readonly { readonly to: string }[];
        pushedTo.push(...messages.map(({ to }) => to));
        return Response.json({ data: messages.map((_, index) => ({ status: "ok", id: `receipt-${index}` })) });
      },
    }),
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  const households = makeHouseholds({
    householdsRepository,
    householdAccessRepository: householdAccessOnFakes(householdsRepository, { deviceTokensRepository }),
    meetingsRepository: makeFakeMeetingsRepository(),
    idGenerator: makeFakeIdGenerator(),
    clock,
    dataOwners: { beforeHousehold: [], afterHousehold: [] },
    timeZoneFollowers: [],
  });
  const phoneOf = (owner: string) => DeviceToken.parse(`ExponentPushToken[${owner}]`);
  await deviceTokensRepository.register(alexAndSamLinked, { memberId: alexId, token: phoneOf("alex"), registeredAt: clock.now() });
  await deviceTokensRepository.register(alexAndSamLinked, { memberId: samId, token: phoneOf("sam"), registeredAt: clock.now() });
  const inAnHour = new Date("2026-12-24T19:00:00.000Z");
  await reminders.scheduleForHousehold(alexAndSamLinked, { key: "pre-meeting", dueAt: inAnHour, notification: { title: "Meeting soon", body: "In 30 minutes" } });

  await households.leaveHouseholdFor(samIdentity);
  clock.set(inAnHour);
  await reminders.dispatchDue();

  expect(pushedTo).toEqual([phoneOf("alex")]);
});
