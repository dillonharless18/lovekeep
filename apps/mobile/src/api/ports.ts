import type {
  ActionItemId,
  ActionItemList,
  AgendaView,
  DeviceToken,
  HouseholdChanges,
  HouseholdExport,
  HouseholdInviteView,
  HouseholdSetup,
  HouseholdView,
  ImportantDateId,
  ImportantDateList,
  ImportantDateView,
  JoinProgress,
  LoveLanguages,
  NewActionItem,
  NewHouseholdInvite,
  NewImportantDate,
  NewTopic,
  ListedActionItemView,
  LocalDate,
  MeetingId,
  MemberId,
  MeetingScheduleSaved,
  MeetingScheduleSetting,
  MeetingScheduleView,
  MeetingView,
  OccurrenceChange,
  PastMeetings,
  Result,
  SignInRequest,
  SignInResponse,
  SummaryView,
  TopicChanges,
  TopicId,
  TopicInbox,
  TopicView,
  Transcript,
  MeetingEnd,
  UploadSlotRequest,
  UploadSlotView,
  WaitingJoinId,
  WaitingToJoin,
} from "@lovekeep/shared";
import type {
  AddActionItemError,
  ChooseActionItemOwnerError,
  EditActionItemError,
  ListActionItemsError,
  MarkActionItemDoneError,
  RemoveActionItemError,
  ReopenActionItemError,
} from "../action-items/core";
import type { LoadAgendaError } from "../agenda/core";
import type { RecordConsentError } from "../consent/core";
import type { RevealPrivateTopicsError } from "../home/reveal";
import type {
  CancelHouseholdInviteError,
  ConfirmWaitingJoinError,
  CreateHouseholdInviteError,
  DeclineWaitingJoinError,
  LoadHouseholdInviteError,
  RedeemJoinCodeError,
  WithdrawWaitingJoinError,
} from "../household-invites/core";
import type { ConfirmUploadError, DiscardRecordingError, GetMeetingError, RequestUploadSlotError } from "../recording/core";
import type { EndMeetingError, StartMeetingError } from "../home/core";
import type { ListPastMeetingsError, MeetingReadError, RetryProcessingError } from "../meetings/core";
import type {
  AddImportantDateError,
  EditImportantDateError,
  ListImportantDatesError,
  RemoveImportantDateError,
} from "../important-dates/core";
import type {
  ChangeOccurrenceError,
  LoadMeetingScheduleError,
  SetMeetingScheduleError,
} from "../schedule/core";

import type {
  DeleteHouseholdError,
  ExportHouseholdError,
  LeaveHouseholdError,
  LoadHouseholdError,
  RegisterDeviceTokenError,
  RequestFailure,
  SetLoveLanguagesError,
  SetUpHouseholdError,
  SignInError,
  UnregisterDeviceTokenError,
  UpdateHouseholdError,
} from "../session/core";
import type {
  AddTopicError,
  EditTopicError,
  ListTopicsError,
  RemoveTopicError,
  ReorderTopicsError,
} from "../topics/core";

export type LovekeepApi = {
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
  readonly setLoveLanguages: (
    sessionToken: string,
    memberId: MemberId,
    loveLanguages: LoveLanguages,
  ) => Promise<Result<HouseholdView, SetLoveLanguagesError>>;
  readonly leaveHousehold: (
    sessionToken: string,
  ) => Promise<Result<void, LeaveHouseholdError>>;
  readonly deleteHousehold: (
    sessionToken: string,
  ) => Promise<Result<void, DeleteHouseholdError>>;
  readonly exportHousehold: (
    sessionToken: string,
  ) => Promise<Result<HouseholdExport, ExportHouseholdError>>;
  readonly createHouseholdInvite: (
    sessionToken: string,
  ) => Promise<Result<NewHouseholdInvite, CreateHouseholdInviteError>>;
  readonly getHouseholdInvite: (
    sessionToken: string,
  ) => Promise<Result<HouseholdInviteView, LoadHouseholdInviteError>>;
  readonly cancelHouseholdInvite: (
    sessionToken: string,
  ) => Promise<Result<void, CancelHouseholdInviteError>>;
  readonly confirmWaitingJoin: (
    sessionToken: string,
    id: WaitingJoinId,
  ) => Promise<Result<void, ConfirmWaitingJoinError>>;
  readonly declineWaitingJoin: (
    sessionToken: string,
    id: WaitingJoinId,
  ) => Promise<Result<void, DeclineWaitingJoinError>>;
  readonly redeemJoinCode: (
    sessionToken: string,
    joinCode: string,
  ) => Promise<Result<WaitingToJoin, RedeemJoinCodeError>>;
  readonly getJoinProgress: (
    sessionToken: string,
  ) => Promise<Result<JoinProgress, RequestFailure>>;
  readonly withdrawWaitingJoin: (
    sessionToken: string,
  ) => Promise<Result<void, WithdrawWaitingJoinError>>;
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
  readonly recordConsent: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<MeetingView, RecordConsentError>>;
  readonly revealPrivateTopics: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<void, RevealPrivateTopicsError>>;
  readonly getMeeting: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<MeetingView, GetMeetingError>>;
  readonly endMeeting: (
    sessionToken: string,
    meetingId: MeetingId,
    end?: MeetingEnd,
  ) => Promise<Result<MeetingView, EndMeetingError>>;
  readonly discardRecording: (
    sessionToken: string,
    meetingId: MeetingId,
    slotNumber: number,
  ) => Promise<Result<MeetingView, DiscardRecordingError>>;
  readonly requestUploadSlot: (
    sessionToken: string,
    meetingId: MeetingId,
    request?: UploadSlotRequest,
  ) => Promise<Result<UploadSlotView, RequestUploadSlotError>>;
  readonly confirmUpload: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<MeetingView, ConfirmUploadError>>;
  readonly retryProcessing: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<MeetingView, RetryProcessingError>>;
  readonly listPastMeetings: (
    sessionToken: string,
    before?: string,
  ) => Promise<Result<PastMeetings, ListPastMeetingsError>>;
  readonly getSummary: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<SummaryView, MeetingReadError>>;
  readonly getTranscript: (
    sessionToken: string,
    meetingId: MeetingId,
  ) => Promise<Result<Transcript, MeetingReadError>>;
  readonly getAgenda: (
    sessionToken: string,
  ) => Promise<Result<AgendaView, LoadAgendaError>>;
  readonly listActionItems: (
    sessionToken: string,
  ) => Promise<Result<ActionItemList, ListActionItemsError>>;
  readonly addActionItem: (
    sessionToken: string,
    actionItem: NewActionItem,
  ) => Promise<Result<ListedActionItemView, AddActionItemError>>;
  readonly updateActionItem: (
    sessionToken: string,
    id: ActionItemId,
    replacement: NewActionItem,
  ) => Promise<Result<ListedActionItemView, EditActionItemError>>;
  readonly removeActionItem: (
    sessionToken: string,
    id: ActionItemId,
  ) => Promise<Result<void, RemoveActionItemError>>;
  readonly chooseActionItemOwner: (
    sessionToken: string,
    id: ActionItemId,
    owner: MemberId,
  ) => Promise<Result<void, ChooseActionItemOwnerError>>;
  readonly markActionItemDone: (
    sessionToken: string,
    id: ActionItemId,
  ) => Promise<Result<void, MarkActionItemDoneError>>;
  readonly reopenActionItem: (
    sessionToken: string,
    id: ActionItemId,
  ) => Promise<Result<void, ReopenActionItemError>>;
  readonly listImportantDates: (
    sessionToken: string,
  ) => Promise<Result<ImportantDateList, ListImportantDatesError>>;
  readonly addImportantDate: (
    sessionToken: string,
    importantDate: NewImportantDate,
  ) => Promise<Result<ImportantDateView, AddImportantDateError>>;
  readonly updateImportantDate: (
    sessionToken: string,
    id: ImportantDateId,
    replacement: NewImportantDate,
  ) => Promise<Result<ImportantDateView, EditImportantDateError>>;
  readonly removeImportantDate: (
    sessionToken: string,
    id: ImportantDateId,
  ) => Promise<Result<void, RemoveImportantDateError>>;
  readonly registerDeviceToken: (
    sessionToken: string,
    token: DeviceToken,
  ) => Promise<Result<void, RegisterDeviceTokenError>>;
  readonly unregisterDeviceToken: (
    sessionToken: string,
    token: DeviceToken,
  ) => Promise<Result<void, UnregisterDeviceTokenError>>;
};
