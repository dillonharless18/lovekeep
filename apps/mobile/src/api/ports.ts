import type {
  AgendaView,
  HouseholdChanges,
  HouseholdExport,
  HouseholdSetup,
  HouseholdView,
  NewTopic,
  LocalDate,
  MeetingScheduleSaved,
  MeetingScheduleSetting,
  MeetingScheduleView,
  MeetingView,
  OccurrenceChange,
  Result,
  SignInRequest,
  SignInResponse,
  TopicChanges,
  TopicId,
  TopicInbox,
  TopicView,
} from "@kin/shared";
import type { LoadAgendaError } from "../agenda/core";
import type { StartMeetingError } from "../home/core";
import type {
  ChangeOccurrenceError,
  LoadMeetingScheduleError,
  SetMeetingScheduleError,
} from "../schedule/core";

import type {
  DeleteHouseholdError,
  ExportHouseholdError,
  LoadHouseholdError,
  SetUpHouseholdError,
  SignInError,
  UpdateHouseholdError,
} from "../session/core";
import type {
  AddTopicError,
  EditTopicError,
  ListTopicsError,
  RemoveTopicError,
  ReorderTopicsError,
} from "../topics/core";

export type KinApi = {
  readonly signIn: (
    request: SignInRequest,
  ) => Promise<Result<SignInResponse, SignInError>>;
  readonly getHousehold: (
    sessionToken: string,
  ) => Promise<Result<HouseholdView, LoadHouseholdError>>;
  readonly setUpHousehold: (
    sessionToken: string,
    setup: HouseholdSetup,
  ) => Promise<Result<HouseholdView, SetUpHouseholdError>>;
  readonly updateHousehold: (
    sessionToken: string,
    changes: HouseholdChanges,
  ) => Promise<Result<HouseholdView, UpdateHouseholdError>>;
  readonly deleteHousehold: (
    sessionToken: string,
  ) => Promise<Result<void, DeleteHouseholdError>>;
  readonly exportHousehold: (
    sessionToken: string,
  ) => Promise<Result<HouseholdExport, ExportHouseholdError>>;
  readonly listTopics: (
    sessionToken: string,
  ) => Promise<Result<TopicInbox, ListTopicsError>>;
  readonly addTopic: (
    sessionToken: string,
    topic: NewTopic,
  ) => Promise<Result<TopicView, AddTopicError>>;
  readonly updateTopic: (
    sessionToken: string,
    id: TopicId,
    changes: TopicChanges,
  ) => Promise<Result<TopicView, EditTopicError>>;
  readonly removeTopic: (
    sessionToken: string,
    id: TopicId,
  ) => Promise<Result<void, RemoveTopicError>>;
  readonly reorderTopics: (
    sessionToken: string,
    order: readonly TopicId[],
  ) => Promise<Result<TopicInbox, ReorderTopicsError>>;
  readonly getMeetingSchedule: (
    sessionToken: string,
  ) => Promise<Result<MeetingScheduleView, LoadMeetingScheduleError>>;
  readonly setMeetingSchedule: (
    sessionToken: string,
    setting: MeetingScheduleSetting,
  ) => Promise<Result<MeetingScheduleSaved, SetMeetingScheduleError>>;
  readonly changeOccurrence: (
    sessionToken: string,
    occurrence: LocalDate,
    change: OccurrenceChange,
  ) => Promise<Result<MeetingScheduleSaved, ChangeOccurrenceError>>;
  readonly startMeeting: (
    sessionToken: string,
  ) => Promise<Result<MeetingView, StartMeetingError>>;
  readonly getAgenda: (
    sessionToken: string,
  ) => Promise<Result<AgendaView, LoadAgendaError>>;
};
