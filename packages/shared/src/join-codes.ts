import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, JoinCode } from "./household-invites";
import { err, ok, type Result } from "./result";

const JOIN_CODE_GROUP_LENGTH = JOIN_CODE_LENGTH / 2;

export const joinCodeFrom = (randomBytes: Uint8Array): JoinCode =>
  JoinCode.parse(
    Array.from(randomBytes, (byte) => JOIN_CODE_ALPHABET.charAt(byte % JOIN_CODE_ALPHABET.length)).join(""),
  );

export const readJoinCode = (typed: string): Result<JoinCode, "join-code-not-valid"> => {
  const read = JoinCode.safeParse(
    typed
      .toUpperCase()
      .replace(/[\s\p{Dash_Punctuation}]/gu, "")
      .replaceAll("O", "0")
      .replace(/[IL]/g, "1"),
  );
  return read.success ? ok(read.data) : err("join-code-not-valid");
};

export const formatJoinCode = (joinCode: JoinCode): string =>
  `${joinCode.slice(0, JOIN_CODE_GROUP_LENGTH)}-${joinCode.slice(JOIN_CODE_GROUP_LENGTH)}`;
