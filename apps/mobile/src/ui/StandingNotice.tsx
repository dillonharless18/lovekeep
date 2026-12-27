import { createContext, useContext, type ReactNode } from "react";

const StandingNoticeContext = createContext<ReactNode>(null);

export const StandingNoticeProvider = StandingNoticeContext.Provider;

export const StandingNotice = () => useContext(StandingNoticeContext);
