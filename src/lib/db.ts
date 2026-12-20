import pg from 'pg';

type Row = pg.QueryResultRow;

export interface Queryable {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

/** The app depends on this interface, so tests can pass a fake database. */
export interface Db extends Queryable {
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * A pool keeps a few database connections open and lends them out.
 * Opening a connection for every request would be slow.
 * A transaction must run all its queries on one connection, so it borrows
 * a client from the pool and returns it at the end.
 */
export function createDb(connectionString: string, onError: (err: Error) => void): Db {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  // Without this listener, a dropped idle connection would crash the process.
  pool.on('error', onError);

  return {
    async query<T extends Row>(text: string, params?: unknown[]) {
      return (await pool.query<T>(text, params)).rows;
    },

    async transaction(work) {
      const client = await pool.connect();
      let failure: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await work({
          async query<T extends Row>(text: string, params?: unknown[]) {
            return (await client.query<T>(text, params)).rows;
          },
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch((rollbackErr: Error) => {
          failure = rollbackErr;
        });
        throw err;
      } finally {
        // Passing an error discards the broken connection instead of reusing it.
        client.release(failure);
      }
    },

    async close() {
      await pool.end();
    },
  };
}

export async function pingDb(db: Queryable): Promise<void> {
  await db.query('SELECT 1');
}
