export type StorageAccountConfig = {
  // Holds the storage account's key: never logged or repeated in an error.
  readonly connectionString: string;
  readonly emulator?: true;
};

export const httpsStorageClient = <Client extends { readonly url: string }>(options: {
  readonly purpose: string;
  readonly connect: () => Client;
  readonly emulator?: true | undefined;
}): Client => {
  const unusable = new Error(
    `The ${options.purpose} connection string doesn't give an https account-key client (the value isn't shown: it holds a secret)`,
  );
  let client: Client;
  try {
    client = options.connect();
  } catch {
    throw unusable;
  }
  if (!options.emulator && new URL(client.url).protocol !== "https:") throw unusable;
  return client;
};
