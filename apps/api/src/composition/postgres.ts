import { makePostgresCouplesRepository } from "../couples/postgres-couples-repository";
import { makeCouples } from "../couples/shell";
import type { ServerDeps } from "../http/server";
import { connectDatabase, migrateToLatest } from "../postgres/database";

export const composeWithPostgres = async (
  databaseUrl: string,
): Promise<ServerDeps> => {
  const db = connectDatabase(databaseUrl);
  await migrateToLatest(db);

  return {
    couples: makeCouples({
      couplesRepository: makePostgresCouplesRepository(db),
    }),
  };
};
