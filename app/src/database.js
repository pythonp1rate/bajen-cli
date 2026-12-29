// BAJEN: talks to Postgres for the Database view, through psql (and through docker for databases in containers).
// Everything runs in Postgres' own read-only mode, unless you've said yes to a change. Passwords never leave this file.

const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NULL = '\u0001null';
const known = new Map(); // id -> { name, about, env } or { name, about, container }
let store = null;        // the file with the addresses you've added, without passwords; main.js tells
const mine = new Map();  // id -> address with its password, until BAJEN closes

const idOf = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);

// postgresql://user:password@host:5432/name (also the way SQLAlchemy writes it) -> what psql wants to know.
function envOf(address) {
  const url = new URL(String(address).trim().replace(/^postgres(ql)?(\+\w+)?:/i, 'http:')); // "http" so every part is read the usual way
  const say = decodeURIComponent;
  const env = { PGHOST: url.hostname || 'localhost', PGPORT: url.port || (/^postgres\S*?:\/\/[^/]*:80(\/|$)/.test(address) ? '80' : '5432'), PGDATABASE: say(url.pathname.slice(1)) || 'postgres' };
  if (url.username) env.PGUSER = say(url.username);
  if (url.password) env.PGPASSWORD = say(url.password);
  const ssl = url.searchParams.get('sslmode');
  if (/^[a-z-]+$/.test(ssl || '')) env.PGSSLMODE = ssl;
  return env;
}
const placeOf = (env) => `${env.PGUSER ? `${env.PGUSER}@` : ''}${env.PGHOST}:${env.PGPORT}`;
const isAddress = (v) => /^postgres(ql)?(\+\w+)?:\/\/\S+$/i.test(v);

// Addresses in the project's .env files, in the folder and two levels down.
function envFiles(root) {
  const out = [];
  const look = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isFile() && /^\.env(\.(local|development|dev))?$/.test(e.name)) out.push(path.join(dir, e.name));
      else if (e.isDirectory() && depth < 2 && !e.name.startsWith('.') && !['node_modules', 'venv', 'dist', 'build'].includes(e.name)) look(path.join(dir, e.name), depth + 1);
    }
  };
  if (root) look(root, 0);
  return out.slice(0, 30);
}
function run(program, args, env, timeout = 40000) {
  return new Promise((resolve, reject) => {
    execFile(program, args, { env: { ...process.env, ...env }, timeout, maxBuffer: 30 * 1024 * 1024 }, (err, out, errText) => {
      if (!err) { resolve({ out, notes: errText }); return; }
      if (err.code === 'ENOENT') { reject(new Error(program === 'psql' ? "psql isn't installed. It comes with PostgreSQL" : "Docker isn't installed")); return; }
      if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') { reject(new Error('That gave far too many rows. Add "limit 200" at the end')); return; }
      if (err.killed) { reject(new Error('The database took too long to answer')); return; }
      if (err.code === 'E2BIG') { reject(new Error('That SQL is too long to run from here')); return; }
      reject(Object.assign(new Error(errText.trim() || err.message), { fromDatabase: true }));
    });
  });
}

async function list(root) {
  known.clear();
  const add = (id, c) => { known.set(id, c); };
  for (const file of envFiles(root)) {
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?[A-Z_][A-Z0-9_]*\s*=\s*(["']?)(postgres\S+?)\1\s*$/i);
      if (!m || !isAddress(m[2])) continue;
      try { const env = envOf(m[2]); add(idOf(file + m[2]), { name: env.PGDATABASE, about: `${placeOf(env)}, from ${path.relative(root, file)}`, env }); } catch { /* not a whole address */ }
    }
  }
  try {
    const { out } = await run('docker', ['ps', '--format', '{{.ID}}\t{{.Names}}\t{{.Image}}'], {}, 5000);
    for (const line of out.split('\n')) {
      const [container, name, image] = line.split('\t');
      if (container && /postgres|postgis|pgvector|timescale/i.test(image)) add(idOf(container), { name, about: `Docker, ${image}`, container });
    }
  } catch { /* no Docker, or it's not running */ }
  for (const address of saved()) {
    try { const id = idOf(address); const env = envOf(mine.get(id) || address); add(id, { name: env.PGDATABASE, about: placeOf(env), env, added: true }); } catch { /* damaged */ }
  }
  if (!process.env.BAJEN_TEST_STATE && fs.existsSync('/run/postgresql/.s.PGSQL.5432')) {
    try {
      const { out } = await run('psql', ['-X', '-At', '-c', "select datname from pg_database where not datistemplate and has_database_privilege(datname, 'connect') order by 1"], { PGDATABASE: 'postgres', PGCONNECT_TIMEOUT: '3' }, 5000);
      for (const name of out.split('\n').filter(Boolean)) add(idOf(`here:${name}`), { name, about: 'On this computer', env: { PGDATABASE: name } });
    } catch { /* you have no user there */ }
  }
  return [...known].map(([id, c]) => ({ id, name: c.name, about: c.about, added: !!c.added }));
}
function saved() { try { const v = JSON.parse(fs.readFileSync(store, 'utf8')); return Array.isArray(v) ? v.filter((a) => typeof a === 'string' && isAddress(a)) : []; } catch { return []; } }
function save(addresses) { fs.mkdirSync(path.dirname(store), { recursive: true }); fs.writeFileSync(store, `${JSON.stringify(addresses, null, 2)}\n`, { mode: 0o600 }); }
function add(address) {
  if (!isAddress(address)) throw new Error('An address looks like postgresql://user@localhost:5432/name');
  envOf(address); // says no if it can't be read
  const plain = address.trim().replace(/^([a-z+0-9]+:\/\/[^:@/]*):[^@]*@/i, '$1@');
  mine.set(idOf(plain), address.trim());
  save([...new Set([...saved(), plain])]);
}
function forget(id) { save(saved().filter((a) => idOf(a) !== id)); mine.delete(id); }

// Read-only mode can be switched off from inside SQL ("set transaction read write", or "commit" and a new start). So
// without your yes, every statement also has to start with a word that only reads. Anything unclear counts as a change.
const onlyReads = (sql) => sql.split(';').map((s) => s.replace(/^(\s+|--[^\n]*(\n|$))+/, '')).filter(Boolean).every((s) => /^(select|with|table|values|show|explain)\b/i.test(s));

// Runs SQL. Gives { csv }, or { needsWrite } if it wants to change something and you haven't said yes.
async function query(id, sql, write = false) {
  const c = known.get(id);
  if (!c) throw new Error("That database isn't in the list any more");
  if (typeof sql !== 'string' || !sql.trim()) throw new Error('Write some SQL first');
  if (sql.trim().startsWith('\\')) throw new Error('Commands that start with \\ only work in psql itself, in the terminal');
  if (!write && !onlyReads(sql)) return { needsWrite: true };
  const args = ['-X', '-q', '--csv', '-w', '-P', `null=${NULL}`, '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-c', sql];
  const options = `-c statement_timeout=30000${write ? '' : ' -c default_transaction_read_only=on'}`;
  try {
    const { out } = c.container
      ? await run('docker', ['exec', '-e', `PGOPTIONS=${options}`, c.container, 'sh', '-c', 'exec psql -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-${POSTGRES_USER:-postgres}}" "$@"', 'sh', ...args], {})
      : await run('psql', args, { PGCONNECT_TIMEOUT: '6', ...c.env, PGOPTIONS: options });
    return { csv: out };
  } catch (err) {
    if (!err.fromDatabase) throw err;
    if (!write && /\b25006:/.test(err.message)) return { needsWrite: true };
    const lines = err.message.split('\n').filter((l) => l.trim() && !/^(LOCATION|PLATS|VARNING|WARNING|NOTIS|NOTICE|DETAIL: .*(collation|jämförelse)|HINT: .*(collation|REFRESH))/i.test(l));
    let text = lines.slice(0, 4).join('\n').replace(/^(\S+:\s+)[0-9A-Z]{5}: /, '$1');
    if (c.env && /could not translate host name|kunde inte översätta/i.test(err.message)) text = `"${c.env.PGHOST}" is probably a name inside Docker. Start the project's containers and the database shows up under Docker in the list.`;
    else if (/no password supplied|inget lösenord/i.test(err.message)) text = 'This database wants a password. Add its address again with the password in it: postgresql://user:password@host/name';
    throw new Error(text);
  }
}

// Tables and views, with their columns.
async function tables(id) {
  const { csv } = await query(id, `select coalesce(json_agg(t order by t.schema, t.name), '[]') as x from (
    select n.nspname as schema, c.relname as name, c.relkind in ('v', 'm') as view, greatest(c.reltuples, 0)::bigint as rows,
      (select json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'key', exists(select 1 from pg_index i where i.indrelid = c.oid and i.indisprimary and a.attnum = any(i.indkey))) order by a.attnum)
        from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in ('information_schema') and n.nspname not like 'pg\\_%' and not c.relispartition limit 2000) t`);
  const text = csv.slice(csv.indexOf('\n') + 1).trim();
  return JSON.parse(text.startsWith('"') ? text.slice(1, -1).replace(/""/g, '"') : text);
}
module.exports = { list, add, forget, tables, query, NULL, setStore: (file) => { store = file; } };
