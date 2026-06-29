import pg from 'pg';

export interface QueryResult<Row extends pg.QueryResultRow = pg.QueryResultRow> {
  rows: Row[];
  rowCount: number | null;
}

export interface Database {
  query<Row extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
}

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : undefined
  });
  pool.on('connect', client => {
    void client.query("SET statement_timeout = '10s'; SET idle_in_transaction_session_timeout = '15s'");
  });
  return pool;
}
