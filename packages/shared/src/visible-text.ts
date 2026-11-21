import { z } from "zod";

// This text reaches email headers, calendar invites and other people's screens,
// so control, format and line-separator characters are refused. The zero-width
// joiner stays, because emoji such as family emoji are built with it.
const HIDDEN_CHARACTERS = /(?!‍)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{S}\p{P}]/u;

export const visibleText = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((text) => !HIDDEN_CHARACTERS.test(text), "no control or format characters")
    .refine((text) => VISIBLE_CHARACTER.test(text), "at least one visible character");
