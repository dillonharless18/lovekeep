import { renderRouter } from "expo-router/testing-library";
import * as NativeIntent from "../app/+native-intent";
import ActionItemsRoute from "../app/action-items";
import AgendaRoute from "../app/agenda";
import ChooseLoveLanguagesRoute from "../app/choose-love-languages";
import ConsentRoute from "../app/consent";
import HouseholdRoute from "../app/household";
import ImportantDatesRoute from "../app/important-dates";
import HomeRoute from "../app/index";
import InvitePartnerRoute from "../app/invite-partner";
import JoinCodeRoute from "../app/join-code";
import LoveLanguagesRoute from "../app/love-languages";
import MeetingsRoute from "../app/meetings";
import OnboardingRoute from "../app/onboarding";
import RecordRoute from "../app/record";
import ScheduleRoute from "../app/schedule";
import SetupRoute from "../app/setup";
import SignInRoute from "../app/sign-in";
import SummaryRoute from "../app/summary";
import TranscriptRoute from "../app/transcript";
import YourDataRoute from "../app/your-data";
import { AppRoot } from "../AppRoot";
import type { Deps } from "../deps";

export const renderAppWith = (deps: Deps, { openedAt = "/" }: { readonly openedAt?: string } = {}) =>
  renderRouter(
    {
      _layout: () => <AppRoot deps={deps} />,
      onboarding: OnboardingRoute,
      "sign-in": SignInRoute,
      setup: SetupRoute,
      index: HomeRoute,
      household: HouseholdRoute,
      "love-languages": LoveLanguagesRoute,
      "choose-love-languages": ChooseLoveLanguagesRoute,
      "invite-partner": InvitePartnerRoute,
      "join-code": JoinCodeRoute,
      schedule: ScheduleRoute,
      agenda: AgendaRoute,
      consent: ConsentRoute,
      record: RecordRoute,
      "your-data": YourDataRoute,
      "action-items": ActionItemsRoute,
      "important-dates": ImportantDatesRoute,
      meetings: MeetingsRoute,
      summary: SummaryRoute,
      transcript: TranscriptRoute,
      "+native-intent": NativeIntent,
    },
    { initialUrl: openedAt },
  );
