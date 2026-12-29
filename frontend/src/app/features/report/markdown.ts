/**
 * Reads the Markdown that TrustLens itself writes, and nothing more. Everything becomes plain
 * text in the page: there is no HTML, no link and no image to come out of analysed code.
 */
export interface Span {
  text: string;
  code?: boolean;
  bold?: boolean;
}

export type Block =
  | { kind: 'text'; spans: Span[] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; items: Span[][] };

export interface Entry {
  title: string;
  /** "Critical", "Large effect" and so on, and the colour it takes. */
  level: string;
  tone: string;
  where: Span[];
  blocks: Block[];
}

export interface Section {
  title: string;
  blocks: Block[];
  entries: Entry[];
}

export interface ReportPage {
  title: string;
  intro: Block[];
  sections: Section[];
}

const INLINE = /\\([\\`*_[\]<>#!|])|`([^`]*)`|\*\*(.+?)\*\*/g;
const LABEL = /^(?:Severity: ([^.]+)|Expected effect: ([^.]+)\. Not measured)\. ?(.*)$/;
const TONES: Record<string, string> = {
  Critical: 'tone-critical',
  High: 'tone-high',
  Medium: 'tone-medium',
  Low: 'tone-low',
};

const unescaped = (text: string) => text.replace(/\\([\\`*_[\]<>#!|])/g, '$1');

export function spans(line: string): Span[] {
  const out: Span[] = [];
  let plain = '';
  let at = 0;
  const flush = () => {
    if (plain) {
      out.push({ text: plain });
      plain = '';
    }
  };
  for (const match of line.matchAll(INLINE)) {
    plain += line.slice(at, match.index);
    at = match.index + match[0].length;
    if (match[1] !== undefined) {
      plain += match[1];
    } else {
      flush();
      out.push(
        match[2] !== undefined
          ? { text: match[2], code: true }
          : { text: unescaped(match[3]), bold: true },
      );
    }
  }
  plain += line.slice(at);
  flush();
  return out;
}

export function readReport(markdown: string): ReportPage {
  const page: ReportPage = { title: '', intro: [], sections: [] };
  const lines = markdown.split('\n');
  let section: Section | undefined;
  let entry: Entry | undefined;
  const into = (): Block[] => entry?.blocks ?? section?.blocks ?? page.intro;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = /^(`{3,})$/.exec(line);
    if (fence) {
      const body: string[] = [];
      while (++index < lines.length && lines[index] !== fence[1]) {
        body.push(lines[index]);
      }
      into().push({ kind: 'code', text: body.join('\n') });
    } else if (line.startsWith('# ')) {
      page.title = unescaped(line.slice(2));
    } else if (line.startsWith('## ')) {
      section = { title: unescaped(line.slice(3)), blocks: [], entries: [] };
      entry = undefined;
      page.sections.push(section);
    } else if (line.startsWith('### ') && section) {
      entry = { title: unescaped(line.slice(4)), level: '', tone: '', where: [], blocks: [] };
      section.entries.push(entry);
    } else if (line.startsWith('- ')) {
      const last = into().at(-1);
      if (last?.kind === 'list' && lines[index - 1].startsWith('- ')) {
        last.items.push(spans(line.slice(2)));
      } else {
        into().push({ kind: 'list', items: [spans(line.slice(2))] });
      }
    } else if (line.trim()) {
      const label: RegExpExecArray | null = entry && !entry.level ? LABEL.exec(line) : null;
      if (entry && label) {
        const word: string = label[1] ?? label[2];
        entry.level = label[1] ? word : `${word} effect`;
        entry.tone = TONES[word] ?? '';
        entry.where = spans(label[3]);
      } else {
        into().push({ kind: 'text', spans: spans(line) });
      }
    }
  }
  return page;
}
