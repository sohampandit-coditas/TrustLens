import { LABEL_WIDTH, spreadLabels } from './labels';

const label = (x: number, push: 'up' | 'down') => ({ x, y: 100, push, lines: 2 });

describe('bench labels', () => {
  it('leaves labels alone when they have room', () => {
    const labels = [label(0, 'down'), label(LABEL_WIDTH, 'down')];

    expect(spreadLabels(labels)).toEqual(labels);
  });

  it('moves a crowded label clear, the way its row allows', () => {
    const [, below] = spreadLabels([label(0, 'down'), label(40, 'down')]);
    const [, above] = spreadLabels([label(0, 'up'), label(40, 'up')]);

    expect(below.y).toBeGreaterThanOrEqual(100 + 2 * 17);
    expect(above.y).toBeLessThanOrEqual(100 - 2 * 17);
  });
});
