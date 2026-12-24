import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";

export const useChecksOnScreen = <Answer>(
  ask: () => Promise<Answer>,
  onAnswer: (answer: Answer) => void,
  waitMs: number | undefined,
) => {
  const { appForeground } = useDeps();
  const [round, setRound] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (waitMs === undefined) return;
      let stillWanted = true;
      const check = async () => {
        const answer = await ask();
        if (!stillWanted) return;
        stillWanted = false;
        onAnswer(answer);
        setRound(round + 1);
      };
      const waiting = setTimeout(check, waitMs);
      const stopListening = appForeground.onReturn(check);
      return () => {
        stillWanted = false;
        clearTimeout(waiting);
        stopListening();
      };
    }, [appForeground, ask, onAnswer, round, waitMs]),
  );
};
