import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createIndex("meetings_unfinished_processing_idx")
    .on("meetings")
    .column("started_at")
    .where(sql.ref("status"), "in", ["uploaded", "processing"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropIndex("meetings_unfinished_processing_idx").execute();
};
