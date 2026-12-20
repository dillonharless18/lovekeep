type Answer = "undetermined" | "granted" | "denied";

let permission: Answer = "undetermined";
let answerWhenAsked: Answer = "granted";
let canAskAgain = true;
let prompts = 0;
let token: string | Error = "ExponentPushToken[this-phone]";
let channels: ReadonlyMap<string, string> = new Map();
let lastResponse: unknown = null;

const statusOf = (answer: Answer) => ({
  status: answer,
  granted: answer === "granted",
  canAskAgain,
});

export const notifications = {
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  useLastNotificationResponse: () => lastResponse,
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: async () => statusOf(permission),
  requestPermissionsAsync: async () => {
    prompts += 1;
    permission = answerWhenAsked;
    return statusOf(permission);
  },
  getExpoPushTokenAsync: async () => {
    if (token instanceof Error) throw token;
    return { type: "expo", data: token };
  },
  setNotificationChannelAsync: async (id: string, channel: { readonly name: string }) => {
    channels = new Map([...channels, [id, channel.name]]);
    return null;
  },
};

export const standIn = {
  reset: () => {
    permission = "undetermined";
    answerWhenAsked = "granted";
    canAskAgain = true;
    prompts = 0;
    token = "ExponentPushToken[this-phone]";
    channels = new Map();
    lastResponse = null;
  },
  respondedWith: (actionIdentifier: string, identifier: string, data: unknown) => {
    lastResponse = { actionIdentifier, notification: { request: { identifier, content: { data } } } };
  },
  alreadyAnswered: (answer: Answer, options: { readonly canAskAgain?: boolean } = {}) => {
    permission = answer;
    canAskAgain = options.canAskAgain ?? true;
  },
  answersPromptWith: (answer: Answer) => {
    answerWhenAsked = answer;
  },
  issuesToken: (issued: string | Error) => {
    token = issued;
  },
  prompts: () => prompts,
  channels: () => channels,
};
