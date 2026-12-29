// Cases for rules/javascript.yaml. `ruleid` must be reported, `ok` must not.
const fs = require('fs');
const needle = require('needle');

function code(req) {
  // ruleid: tl.js.code-injection
  const preTax = eval(req.body.preTax);
  // ok: tl.js.code-injection
  const fixed = eval('1 + 1');
  // ok: tl.js.code-injection
  const safe = eval(parseInt(req.body.preTax));
  return [preTax, fixed, safe];
}

function command(req, child_process) {
  // ruleid: tl.js.command-injection
  child_process.exec('ping ' + req.query.host);
  // ok: tl.js.command-injection
  child_process.exec('ping localhost');
}

function sql(req, db) {
  // ruleid: tl.js.sql-injection
  db.query("SELECT * FROM users WHERE name = '" + req.body.name + "'");
  // ok: tl.js.sql-injection
  db.query('SELECT * FROM users WHERE name = ?', [req.body.name]);
}

function nosql(req, users) {
  // ruleid: tl.js.nosql-injection
  users.find({ $where: 'this.name == ' + req.query.name });
  // ok: tl.js.nosql-injection
  users.find({ name: req.query.name });
}

function redirect(req, res) {
  // ruleid: tl.js.open-redirect
  res.redirect(req.query.url);
  // ok: tl.js.open-redirect
  res.redirect('/login');
}

function fetching(req) {
  const url = req.query.url + req.query.symbol;
  // ruleid: tl.js.ssrf
  needle.get(url, () => {});
  // ok: tl.js.ssrf
  needle.get('https://example.com', () => {});
}

function files(req, path) {
  // ruleid: tl.js.path-traversal
  fs.readFile(req.query.name, () => {});
  // ok: tl.js.path-traversal
  fs.readFile(path.basename(req.query.name), () => {});
}

function page(req, res) {
  // ruleid: tl.js.xss
  res.send('<h1>' + req.query.title + '</h1>');
  // ok: tl.js.xss
  res.send(JSON.stringify(req.query.title));
}

function where(userId, threshold) {
  // ruleid: tl.js.where-built-from-values
  const built = { $where: `this.userId == ${userId} && this.stocks > '${threshold}'` };
  // ok: tl.js.where-built-from-values
  const fixed = { $where: 'this.stocks > 10' };
  return [built, fixed];
}

async function loops(ids, users, load) {
  for (const id of ids) {
    // ruleid: tl.js.query-in-loop
    users.findOne({ id });
  }
  // ok: tl.js.query-in-loop
  await users.findMany(ids);
  for (const id of ids) {
    // ruleid: tl.js.await-in-loop
    await load(id);
  }
  // ok: tl.js.await-in-loop
  await Promise.all(ids.map((id) => load(id)));
}

const blocking = (req, res) => {
  // ruleid: tl.js.blocking-call
  res.send(fs.readFileSync('page.html'));
};

// ok: tl.js.blocking-call
const config = fs.readFileSync('config.json');

async function everything(users, limited) {
  // ruleid: tl.js.unbounded-query
  const all = users.find({}).toArray();
  // ok: tl.js.unbounded-query
  const some = limited.find({}).limit(50).toArray();
  return [all, some];
}

module.exports = { code, command, sql, nosql, redirect, fetching, files, page, where, loops, blocking, config, everything };
