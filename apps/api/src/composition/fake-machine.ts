import type { Machine } from "./config";

export const makeFakeMachine = ({
  address,
  files = {},
}: { readonly address?: string; readonly files?: Readonly<Record<string, string>> } = {}): Machine => ({
  networkAddress: () => address,
  readTextFile: (path) => {
    const text = files[path];
    if (text === undefined) throw Object.assign(new Error(`no such file, open '${path}'`), { code: "ENOENT" });
    return text;
  },
});
