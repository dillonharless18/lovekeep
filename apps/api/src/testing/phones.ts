import { PhoneId } from "@lovekeep/shared";
import type { MeetingPhone } from "../meetings/held-on";
import { alexId, samId } from "./households";

export const alexsPhoneId = PhoneId.parse("a1000000-0000-4000-8000-000000000001");
export const alexsTabletId = PhoneId.parse("a2000000-0000-4000-8000-000000000002");

export const alexsPhone: MeetingPhone = { memberId: alexId, phoneId: alexsPhoneId };
export const alexsTablet: MeetingPhone = { memberId: alexId, phoneId: alexsTabletId };
export const samsPhone: MeetingPhone = { memberId: samId, phoneId: PhoneId.parse("b1000000-0000-4000-8000-000000000003") };
