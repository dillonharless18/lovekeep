import { err, type Result } from "@lovekeep/shared";

const LOVEKEEP_ANSWERS_WITHIN_MS = 10_000;

export const unreachableIfSlow = async <T, E extends string>(
  answer: Promise<Result<T, E | "unreachable">>,
): Promise<Result<T, E | "unreachable">> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<Result<T, E | "unreachable">>((resolve) => {
    timer = setTimeout(() => resolve(err("unreachable")), LOVEKEEP_ANSWERS_WITHIN_MS);
  });
  return Promise.race([answer, timeUp]).finally(() => clearTimeout(timer));
};
