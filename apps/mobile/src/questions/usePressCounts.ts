import { useState } from "react";
import { useDeps } from "../deps";
import { confirmationCounts } from "./core";

export const usePressCounts = () => {
  const { clock } = useDeps();
  const [askedAt] = useState(() => clock.now());
  return () => confirmationCounts(askedAt, clock.now());
};
