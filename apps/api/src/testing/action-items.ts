import { ActionItemId } from "@lovekeep/shared";
import type { HandAddedActionItem } from "../action-items/core";
import { alexId, jordanId, samId } from "./households";

export const aMeetingsActionItemId = ActionItemId.parse("2a000000-0000-4000-8000-000000000001");
export const anotherMeetingsActionItemId = ActionItemId.parse("2a000000-0000-4000-8000-000000000002");

export const bookTheCabin: HandAddedActionItem = {
  id: ActionItemId.parse("4e000000-0000-4000-8000-000000000001"),
  text: "Book the cabin",
  owner: alexId,
  dueOn: "2026-12-12",
  addedAt: new Date("2026-11-20T09:30:00.000Z"),
};

export const callTheInsurer: HandAddedActionItem = {
  id: ActionItemId.parse("4e000000-0000-4000-8000-000000000002"),
  text: "Call the insurer",
  owner: samId,
  dueOn: null,
  addedAt: new Date("2026-11-20T09:45:00.000Z"),
};

export const jordansErrand: HandAddedActionItem = {
  id: ActionItemId.parse("4e000000-0000-4000-8000-000000000003"),
  text: "Pick up the dry cleaning",
  owner: jordanId,
  dueOn: null,
  addedAt: new Date("2026-11-20T09:30:00.000Z"),
};
