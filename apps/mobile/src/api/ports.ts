import type {
  HouseholdChanges,
  HouseholdExport,
  HouseholdSetup,
  HouseholdView,
  NewTopic,
  Result,
  SignInRequest,
  SignInResponse,
  TopicChanges,
  TopicId,
  TopicInbox,
  TopicView,
} from "@kin/shared";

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
  // The Topic Inbox as the signed-in Member sees it, in order.
  readonly listTopics: (
    sessionToken: string,
  ) => Promise<Result<TopicInbox, ListTopicsError>>;
  // Adds a Topic by the signed-in Member to the end of the inbox.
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
  // The order names every Topic the inbox showed, in the order wanted.
  readonly reorderTopics: (
    sessionToken: string,
    order: readonly TopicId[],
  ) => Promise<Result<TopicInbox, ReorderTopicsError>>;
};
