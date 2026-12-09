import { describe, expect, it } from 'vitest';
import { modulateDrawingColor } from './pptxTemplateImport';

describe('DrawingML color modifiers', () => {
  it('darkens a scheme color with lumMod instead of keeping the base color', () => {
    expect(modulateDrawingColor('FFFFFF', [{ kind: 'lumMod', amount: 15000 }])).toBe('262626');
    expect(modulateDrawingColor('000000', [{ kind: 'lumOff', amount: 60000 }])).toBe('999999');
    expect(modulateDrawingColor('FFFFFF', [{ kind: 'shade', amount: 50000 }])).toBe('808080');
  });
});
