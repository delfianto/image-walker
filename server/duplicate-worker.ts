import { Database } from "bun:sqlite";
import { handleTask } from "./background";
import { matchDuplicates, type FingerprintRow } from "./duplicate-matches";
type Request = {
  database: string;
  sql: string;
  values: Record<string, string | number | null>;
  id: string;
  offset: number;
  filter: string;
};

handleTask(({ database, sql, values, id, offset, filter }: Request) => {
  const db = new Database(database, { readonly: true, strict: true });
  try {
    return db
      .transaction(() => {
        const rows = db
          .query<
            FingerprintRow,
            typeof values
          >(`SELECT media.path,media.file_version AS version,f.exact,f.visual FROM media
        JOIN fingerprints f ON media.path=f.path AND f.version=media.file_version AND f.library_id=$lib
        WHERE ${sql} ORDER BY media.path`)
          .iterate({ ...values, lib: id });
        const dismissed = new Set(
          db
            .query<{ pair: string }, [string]>("SELECT pair FROM dismissed WHERE library_id=?")
            .all(id)
            .map((row) => row.pair),
        );
        return matchDuplicates(rows, dismissed, offset, filter);
      })
      .deferred();
  } finally {
    db.close();
  }
});
