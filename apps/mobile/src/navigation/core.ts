const SCREENS_WITH_THEIR_OWN_WAY_ON: readonly string[] = ["onboarding", "setup", "index", "record"];

export const showsBack = (screen: string): boolean => !SCREENS_WITH_THEIR_OWN_WAY_ON.includes(screen);
