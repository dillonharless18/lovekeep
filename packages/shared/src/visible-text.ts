import { z } from "zod";

// This text reaches email headers, calendar invites and other people's screens,
// so control, format and line-separator characters are refused. The zero-width
// joiner stays, because emoji such as family emoji are built with it.
// Half of a surrogate pair is refused too: Postgres won't store one in jsonb.
// Hangul fillers and the blank Braille pattern are letters or symbols that render blank.
const HIDDEN_CHARACTERS = /(?!\u200D)[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const VISIBLE_CHARACTER = /(?![\u115F\u1160\u3164\uFFA0\u2800])[\p{L}\p{N}\p{S}\p{P}]/u;

export const visibleText = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((text) => !HIDDEN_CHARACTERS.test(text), "no control or format characters")
    .refine((text) => VISIBLE_CHARACTER.test(text), "at least one visible character");
