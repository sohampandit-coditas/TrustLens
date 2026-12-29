import { BenchEvent } from './events';

/**
 * SAMPLE DATA for the gallery. None of this was found in any codebase.
 * Real investigations will supply events of the same shape.
 */
export const SAMPLE_EVENTS: readonly BenchEvent[] = [
  {
    kind: 'finding_opened',
    finding: 'sql',
    title: 'SQL built from request input',
    severity: 'critical',
    source: {
      what: 'query parameter',
      file: 'sample/orders.py',
      line: 24,
      code: "term = request.args['q']",
    },
    sink: {
      what: 'database query',
      file: 'sample/orders.py',
      line: 31,
      code: 'db.execute(f"SELECT * FROM orders WHERE ref = \'{term}\'")',
    },
  },
  {
    kind: 'finding_opened',
    finding: 'path',
    title: 'File path taken from upload name',
    severity: 'high',
    source: {
      what: 'upload file name',
      file: 'sample/files.py',
      line: 12,
      code: 'name = upload.filename',
    },
    sink: {
      what: 'file write',
      file: 'sample/files.py',
      line: 19,
      code: "target = open(os.path.join(UPLOADS, name), 'wb')",
    },
  },
  {
    kind: 'finding_opened',
    finding: 'load',
    title: 'Untrusted data deserialised',
    severity: 'high',
    source: {
      what: 'request body',
      file: 'sample/jobs.py',
      line: 8,
      code: 'payload = request.get_data()',
    },
    sink: {
      what: 'object loader',
      file: 'sample/worker.py',
      line: 40,
      code: 'job = pickle.loads(message.body)',
    },
  },
  {
    kind: 'finding_opened',
    finding: 'html',
    title: 'Unescaped text in a page',
    severity: 'medium',
    source: {
      what: 'comment field',
      file: 'sample/comments.py',
      line: 17,
      code: "body = form['comment']",
    },
    sink: {
      what: 'HTML template',
      file: 'sample/thread.html',
      line: 6,
      code: '{{ comment.body | safe }}',
    },
  },
  {
    kind: 'finding_opened',
    finding: 'hash',
    title: 'Weak hash used for a token',
    severity: 'low',
    source: { what: 'user id', file: 'sample/links.py', line: 5, code: 'raw = str(user.id)' },
    sink: {
      what: 'MD5 digest',
      file: 'sample/links.py',
      line: 9,
      code: 'token = hashlib.md5(raw.encode()).hexdigest()',
    },
  },
  {
    kind: 'evidence_added',
    finding: 'sql',
    element: 'scanner',
    note: 'string formatting inside a query call.',
  },
  {
    kind: 'evidence_added',
    finding: 'path',
    element: 'scanner',
    note: 'request value reaches a file open.',
  },
  { kind: 'evidence_added', finding: 'load', element: 'scanner', note: 'unsafe loader called.' },
  { kind: 'evidence_added', finding: 'html', element: 'scanner', note: 'autoescape turned off.' },
  { kind: 'evidence_added', finding: 'hash', element: 'scanner', note: 'MD5 call.' },
  {
    kind: 'evidence_added',
    finding: 'sql',
    element: 'trace',
    note: 'the parameter reaches the query unchanged.',
  },
  {
    kind: 'evidence_added',
    finding: 'path',
    element: 'trace',
    note: 'the file name is joined to the upload folder.',
  },
  {
    kind: 'evidence_added',
    finding: 'sql',
    element: 'ai',
    note: 'no parameter binding on any branch.',
  },
  {
    kind: 'challenged',
    finding: 'path',
    element: 'verify',
    question: 'does anything strip directory parts first?',
  },
  {
    kind: 'evidence_added',
    finding: 'path',
    element: 'ai',
    note: 'nothing sanitises the name before the join.',
  },
  {
    kind: 'status_changed',
    finding: 'path',
    element: 'verify',
    status: 'validated',
    reason: 'the challenge was answered and the path holds.',
  },
  {
    kind: 'evidence_missing',
    finding: 'load',
    element: 'trace',
    note: 'the job passes through a queue that could not be followed.',
  },
  {
    kind: 'status_changed',
    finding: 'load',
    element: 'verify',
    status: 'needs_investigation',
    reason: 'one link in the path is unproven.',
  },
  {
    kind: 'status_changed',
    finding: 'html',
    element: 'ai',
    status: 'false_positive',
    reason: 'the value is escaped before it is stored.',
  },
  {
    kind: 'evidence_added',
    finding: 'sql',
    element: 'verify',
    note: 'a crafted value returned other rows in isolation.',
  },
  {
    kind: 'status_changed',
    finding: 'sql',
    element: 'verify',
    status: 'reproduced',
    reason: 'triggered in an isolated copy.',
  },
];
