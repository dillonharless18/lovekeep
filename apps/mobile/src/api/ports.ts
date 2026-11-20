import type {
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
import type {
  ChangeOccurrenceError,
  LoadMeetingScheduleError,
  SetMeetingScheduleError,
  StartMeetingError,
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
  // Deletes the Household and all its data for real, and ends every session
  // of its Members, this one included.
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
  // Sets or changes the recurrence; the Members' calendar invite follows.
  readonly setMeetingSchedule: (
    sessionToken: string,
    setting: MeetingScheduleSetting,
  ) => Promise<Result<MeetingScheduleSaved, SetMeetingScheduleError>>;
  // Skips or moves the Meeting the recurrence puts on `occurrence`, or puts
  // it back.
  readonly changeOccurrence: (
    sessionToken: string,
    occurrence: LocalDate,
    change: OccurrenceChange,
  ) => Promise<Result<MeetingScheduleSaved, ChangeOccurrenceError>>;
  // Starts a Meeting now, or joins the one already in progress.
  readonly startMeeting: (
    sessionToken: string,
  ) => Promise<Result<MeetingView, StartMeetingError>>;
};
