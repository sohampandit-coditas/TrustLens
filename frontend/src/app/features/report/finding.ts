import { Block, Entry, Span } from './markdown';

/** A block of a finding, with its code split into numbered lines and the faulty one marked. */
export type FindingBlock =
  | Exclude<Block, { kind: 'code' }>
  | { kind: 'lines'; lines: { number: string; text: string; hit: boolean }[] };

const lineIn = (spans: Span[]): string | undefined => {
  const place = spans.length === 2 && spans[0].code ? spans[1].text : '';
  return /^, line (\d+)$/.exec(place)?.[1];
};

export function findingBlocks(entry: Entry): FindingBlock[] {
  // A finding in several places names each place just before its code.
  let faulty = lineIn(entry.where);
  return entry.blocks.map((block) => {
    if (block.kind === 'text') {
      faulty = lineIn(block.spans) ?? faulty;
    }
    if (block.kind !== 'code') {
      return block;
    }
    const lines = block.text.split('\n').map((line) => {
      const [, number, text] = /^ *(\d+)(?: {2}(.*))?$/.exec(line) ?? [null, '', line];
      return { number, text: text ?? '', hit: number !== '' && number === faulty };
    });
    // The indentation that all the lines share says nothing and pushes the code off a phone.
    const filled = lines.filter((line) => line.text.trim());
    const shared = Math.min(...filled.map((line) => line.text.search(/\S/)));
    return {
      kind: 'lines',
      lines: lines.map((line) => ({ ...line, text: line.text.slice(filled.length ? shared : 0) })),
    };
  });
}
