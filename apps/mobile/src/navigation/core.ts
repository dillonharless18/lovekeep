const SCREENS_WITHOUT_BACK: readonly string[] = ["onboarding", "setup", "index", "record"];

export const showsBack = (screen: string): boolean => !SCREENS_WITHOUT_BACK.includes(screen);

export type WayBackTo = { readonly kind: "back" } | { readonly kind: "home" };

export const wayBackFrom = ({ canGoBack }: { readonly canGoBack: boolean }): WayBackTo =>
  canGoBack ? { kind: "back" } : { kind: "home" };
