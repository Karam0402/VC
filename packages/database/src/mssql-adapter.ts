/**
 * Prisma driver adapter for SQL Server over the msnodesqlv8 (ODBC) driver.
 *
 * This is @prisma/adapter-mssql 7.10.1 with one change: it talks to SQL Server through
 * `mssql/msnodesqlv8` instead of `mssql` (tedious). The ODBC driver supports Windows
 * authentication (Trusted_Connection=yes) and the shared-memory protocol, so a local
 * SQL Server Express instance works without TCP/IP, the SQL Browser service or a SQL login.
 *
 * Derived from @prisma/adapter-mssql (Apache License 2.0, Copyright Prisma Data, Inc.).
 *
 * DATABASE_URL is an ODBC connection string, for example:
 *   Driver={ODBC Driver 18 for SQL Server};Server=localhost\SQLEXPRESS;Database=VelvetCrust;Trusted_Connection=yes;TrustServerCertificate=yes;
 */
import {
  type ColumnType,
  ColumnTypeEnum,
  Debug,
  DriverAdapterError,
  type IsolationLevel,
  type SqlDriverAdapter,
  type SqlDriverAdapterFactory,
  type SqlQuery,
  type SqlQueryable,
  type SqlResultSet,
  type Transaction,
  type TransactionOptions,
} from "@prisma/driver-adapter-utils";
import { Mutex } from "async-mutex";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import sqlModule from "mssql/msnodesqlv8.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql: any = sqlModule;
const debug = Debug("prisma:driver-adapter:mssql-odbc");
const ADAPTER_NAME = "@prisma/adapter-mssql";

/** Normalises the connection string: makes sure an ODBC driver is named. */
export function toOdbcConnectionString(connectionString: string): string {
  let cs = connectionString.trim();
  if (!/(^|;)\s*driver\s*=/i.test(cs)) cs = `Driver={ODBC Driver 18 for SQL Server};${cs}`;
  return cs;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapColumnType(col: any): ColumnType {
  switch (col.type) {
    case sql.VarChar:
    case sql.Char:
    case sql.NVarChar:
    case sql.NChar:
    case sql.Text:
    case sql.NText:
    case sql.Xml:
      return ColumnTypeEnum.Text;
    case sql.Bit:
      return ColumnTypeEnum.Boolean;
    case sql.TinyInt:
    case sql.SmallInt:
    case sql.Int:
      return ColumnTypeEnum.Int32;
    case sql.BigInt:
      return ColumnTypeEnum.Int64;
    case sql.DateTime2:
    case sql.SmallDateTime:
    case sql.DateTime:
    case sql.DateTimeOffset:
      return ColumnTypeEnum.DateTime;
    case sql.Real:
      return ColumnTypeEnum.Float;
    case sql.Float:
    case sql.Money:
    case sql.SmallMoney:
      return ColumnTypeEnum.Double;
    case sql.UniqueIdentifier:
      return ColumnTypeEnum.Uuid;
    case sql.Decimal:
    case sql.Numeric:
      return ColumnTypeEnum.Numeric;
    case sql.Date:
      return ColumnTypeEnum.Date;
    case sql.Time:
      return ColumnTypeEnum.Time;
    case sql.VarBinary:
    case sql.Binary:
    case sql.Image:
      return ColumnTypeEnum.Bytes;
    default:
      throw new DriverAdapterError({ kind: "UnsupportedNativeDataType", type: col?.udt?.name ?? String(col?.type?.name ?? "N/A") });
  }
}

function mapIsolationLevel(level: IsolationLevel): any {
  switch (level) {
    case "READ COMMITTED":
      return sql.ISOLATION_LEVEL.READ_COMMITTED;
    case "READ UNCOMMITTED":
      return sql.ISOLATION_LEVEL.READ_UNCOMMITTED;
    case "REPEATABLE READ":
      return sql.ISOLATION_LEVEL.REPEATABLE_READ;
    case "SERIALIZABLE":
      return sql.ISOLATION_LEVEL.SERIALIZABLE;
    case "SNAPSHOT":
      return sql.ISOLATION_LEVEL.SNAPSHOT;
    default:
      throw new DriverAdapterError({ kind: "InvalidIsolationLevel", level });
  }
}

const pad = (n: number, z = 2) => String(n).padStart(z, "0");
function formatDateTime(date: Date): string {
  const ms = date.getUTCMilliseconds();
  return (
    pad(date.getUTCFullYear(), 4) + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate()) + " " +
    pad(date.getUTCHours()) + ":" + pad(date.getUTCMinutes()) + ":" + pad(date.getUTCSeconds()) +
    (ms ? "." + String(ms).padStart(3, "0") : "")
  );
}
function formatDate(date: Date): string {
  return pad(date.getUTCFullYear(), 4) + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
}
function formatTime(date: Date): string {
  const ms = date.getUTCMilliseconds();
  return pad(date.getUTCHours()) + ":" + pad(date.getUTCMinutes()) + ":" + pad(date.getUTCSeconds()) + (ms ? "." + String(ms).padStart(3, "0") : "");
}

function mapArg(arg: any, argType: any): any {
  if (arg === null || arg === undefined) return null;
  if (typeof arg === "string" && argType.scalarType === "bigint") arg = BigInt(arg);
  if (typeof arg === "bigint") {
    if (arg >= BigInt(Number.MIN_SAFE_INTEGER) && arg <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(arg);
    return arg.toString();
  }
  if (typeof arg === "string" && argType.scalarType === "datetime") arg = new Date(arg);
  if (arg instanceof Date) {
    switch (argType.dbType) {
      case "TIME":
        return formatTime(arg);
      case "DATE":
        return formatDate(arg);
      default:
        return formatDateTime(arg);
    }
  }
  if (typeof arg === "string" && argType.scalarType === "bytes") return Buffer.from(arg, "base64");
  if (ArrayBuffer.isView(arg)) return Buffer.from(arg.buffer, arg.byteOffset, arg.byteLength);
  return arg;
}

function mapRow(row: any[], columns: any[] | undefined): unknown[] {
  return row.map((value, i) => {
    const type = columns?.[i]?.type;
    if (value instanceof Date) {
      if (type === sql.Time) return value.toISOString().split("T")[1]!.replace("Z", "");
      return value.toISOString();
    }
    if (typeof value === "number" && type === sql.Real) {
      for (let digits = 7; digits <= 9; digits++) {
        const parsed = Number.parseFloat(value.toPrecision(digits));
        if (value === new Float32Array([parsed])[0]) return parsed;
      }
      return value;
    }
    if (typeof value === "string" && type === sql.UniqueIdentifier) return value.toLowerCase();
    if (typeof value === "boolean" && type === sql.Bit) return value ? 1 : 0;
    // ODBC returns DECIMAL/NUMERIC as JS numbers; Prisma expects a decimal string.
    if (typeof value === "number" && (type === sql.Decimal || type === sql.Numeric)) return String(value);
    return value;
  });
}

function sqlErrorNumber(error: any): number | undefined {
  if (typeof error?.number === "number") return error.number;
  const orig = error?.originalError;
  if (typeof orig?.number === "number") return orig.number;
  if (typeof orig?.code === "number") return orig.code;
  if (typeof orig?.info?.number === "number") return orig.info.number;
  return undefined;
}

function mapDriverError(error: any, number: number): any {
  const message: string = error.message ?? "";
  switch (number) {
    case 3902:
    case 3903:
    case 3971:
      return { kind: "TransactionAlreadyClosed", cause: message };
    case 8169:
      return { kind: "InconsistentColumnData", cause: message };
    case 18456:
      return { kind: "AuthenticationFailed", user: message.split("'").at(1) };
    case 4060:
      return { kind: "DatabaseDoesNotExist", db: message.split('"').at(1) };
    case 515: {
      const field = message.match(/column '([^']+)'/)?.[1];
      return { kind: "NullConstraintViolation", constraint: field ? { fields: [field] } : undefined };
    }
    case 1801:
      return { kind: "DatabaseAlreadyExists", db: message.split("'").at(1) };
    case 2627:
    case 2601: {
      // "Cannot insert duplicate key row in object 'dbo.users' with unique index 'users_email_key'."
      // "Violation of UNIQUE KEY constraint 'users_email_key'. Cannot insert duplicate key in object 'dbo.users'."
      const index = message.match(/(?:unique index|constraint) '([^']+)'/i)?.[1];
      const table = message.match(/object '([^']+)'/i)?.[1]?.split(".").pop();
      return { kind: "UniqueConstraintViolation", constraint: index ? { index } : undefined, table };
    }
    case 547: {
      const index = message.match(/constraint "([^"]+)"/i)?.[1];
      return { kind: "ForeignKeyConstraintViolation", constraint: index ? { index } : undefined };
    }
    case 2628:
      return { kind: "LengthMismatch", column: message.split("'").at(3) };
    case 208:
      return { kind: "TableDoesNotExist", table: message.match(/'([^']+)'/)?.[1] };
    case 207:
      return { kind: "ColumnNotFound", column: message.match(/'([^']+)'/)?.[1] };
    case 1205:
      return { kind: "TransactionWriteConflict" };
    case 5828:
      return { kind: "TooManyConnections", cause: message };
    case 220:
    case 232:
    case 236:
    case 242:
    case 244:
    case 248:
    case 517:
    case 8115:
      return { kind: "ValueOutOfRange", cause: message };
    default:
      return { kind: "mssql", code: number, message };
  }
}

function convertDriverError(error: any): any {
  const number = sqlErrorNumber(error);
  if (typeof error?.message === "string" && number !== undefined) {
    return { originalCode: String(error.code ?? number), originalMessage: error.message, ...mapDriverError(error, number) };
  }
  throw error;
}

class MssqlQueryable implements SqlQueryable {
  readonly provider = "sqlserver" as const;
  readonly adapterName = ADAPTER_NAME;
  constructor(protected conn: any) {}

  async queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    if (process.env.MSSQL_ODBC_TRACE) console.error("SQL>", query.sql, JSON.stringify(query.args));
    debug("[js::query_raw] %O", query);
    const { recordset, columns: columnsList } = await this.performIO(query);
    const columns = columnsList?.[0];
    return {
      columnNames: columns?.map((col: any) => col.name) ?? [],
      columnTypes: columns?.map(mapColumnType) ?? [],
      rows: recordset?.map((row: any[]) => mapRow(row, columns)) ?? [],
    };
  }

  async executeRaw(query: SqlQuery): Promise<number> {
    debug("[js::execute_raw] %O", query);
    const res = await this.performIO(query);
    return res.rowsAffected?.reduce((a: number, b: number) => a + b, 0) ?? 0;
  }

  protected async performIO(query: SqlQuery): Promise<any> {
    try {
      const req = this.conn.request();
      req.arrayRowMode = true;
      for (let i = 0; i < query.args.length; i++) {
        const argType: any = query.argTypes[i];
        const value = mapArg(query.args[i], argType);
        if (value === null && argType?.scalarType === "bytes") req.input(`prm${i + 1}`, sql.VarBinary, null);
        else if (value === null) req.input(`prm${i + 1}`, sql.NVarChar, null);
        else if (typeof value === "string") req.input(`prm${i + 1}`, sql.NVarChar(sql.MAX), value);
        else req.input(`prm${i + 1}`, value);
      }
      // The ODBC driver names its own markers @P1, @P2..., so our parameters get other names.
      return await req.query(query.args.length ? query.sql.replace(/@P(\d+)\b/g, "@prm$1") : query.sql);
    } catch (e) {
      this.onError(e);
    }
  }

  protected onError(error: unknown): never {
    debug("Error in performIO: %O", error);
    throw new DriverAdapterError(convertDriverError(error));
  }
}

class MssqlTransaction extends MssqlQueryable implements Transaction {
  #mutex = new Mutex();
  constructor(
    private transaction: any,
    readonly options: TransactionOptions,
  ) {
    super(transaction);
  }

  protected override async performIO(query: SqlQuery): Promise<any> {
    const release = await this.#mutex.acquire();
    try {
      return await super.performIO(query);
    } finally {
      release();
    }
  }

  async commit(): Promise<void> {
    debug("[js::commit]");
    const release = await this.#mutex.acquire();
    try {
      await this.transaction.commit();
    } finally {
      release();
    }
  }

  async rollback(): Promise<void> {
    debug("[js::rollback]");
    const release = await this.#mutex.acquire();
    try {
      await this.transaction.rollback().catch((e: any) => {
        if (e?.code === "EABORT") return;
        throw e;
      });
    } finally {
      release();
    }
  }

  async createSavepoint(name: string): Promise<void> {
    await this.executeRaw({ sql: `SAVE TRANSACTION ${name}`, args: [], argTypes: [] } as unknown as SqlQuery);
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    await this.executeRaw({ sql: `ROLLBACK TRANSACTION ${name}`, args: [], argTypes: [] } as unknown as SqlQuery);
  }
}

class PrismaMssqlOdbcAdapter extends MssqlQueryable implements SqlDriverAdapter {
  constructor(private pool: any) {
    super(pool);
  }

  executeScript(): Promise<void> {
    throw new Error("Method not implemented.");
  }

  async startTransaction(isolationLevel?: IsolationLevel): Promise<Transaction> {
    const tx = this.pool.transaction();
    tx.on("error", (err: unknown) => debug("Error from pool connection: %O", err));
    try {
      await tx.begin(isolationLevel !== undefined ? mapIsolationLevel(isolationLevel) : undefined);
      return new MssqlTransaction(tx, { usePhantomQuery: true });
    } catch (e) {
      this.onError(e);
    }
  }

  getConnectionInfo() {
    return { maxBindValues: 2098, supportsRelationJoins: false };
  }

  async dispose(): Promise<void> {
    await this.pool.close();
  }

  underlyingDriver() {
    return this.pool;
  }
}

export class PrismaMssqlOdbc implements SqlDriverAdapterFactory {
  readonly provider = "sqlserver" as const;
  readonly adapterName = ADAPTER_NAME;
  readonly #connectionString: string;
  readonly #poolMax: number;

  constructor(connectionString: string, options: { poolMax?: number } = {}) {
    this.#connectionString = toOdbcConnectionString(connectionString);
    // msnodesqlv8 runs every query on a libuv worker thread (UV_THREADPOOL_SIZE, default 4).
    // If as many queries as there are threads sit waiting on a row lock, the transaction that
    // holds the lock can never run its next statement, and everything stalls until the query
    // timeout. Keeping the pool below the thread count makes that impossible. Raise
    // UV_THREADPOOL_SIZE in the environment (start scripts and test configs set 16) for more connections.
    const threads = Number(process.env.UV_THREADPOOL_SIZE) || 4;
    this.#poolMax = Math.max(1, Math.min(options.poolMax ?? 10, threads - 1));
  }

  async connect(): Promise<SqlDriverAdapter> {
    const pool = new sql.ConnectionPool({
      connectionString: this.#connectionString,
      pool: { max: this.#poolMax, min: 0, idleTimeoutMillis: 30_000 },
      options: { useUTC: true },
    });
    pool.on("error", (err: unknown) => debug("Error from pool client: %O", err));
    await pool.connect();
    return new PrismaMssqlOdbcAdapter(pool);
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
