import { DEFAULT_ACTION_IDENTIFIER, useLastNotificationResponse } from "expo-notifications";
import type { LastNotificationTap } from "./ports";

export const useExpoLastNotificationTap: LastNotificationTap = () => {
  const response = useLastNotificationResponse();
  if (!response || response.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER) return undefined;
  const { identifier, content } = response.notification.request;
  return { id: identifier, data: content.data };
};
