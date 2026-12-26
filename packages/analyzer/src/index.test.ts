import { describe, expect, it } from 'vitest';
import { ANALYZER_VERSION } from './index.js';

describe('@ripplecite/analyzer', () => {
  it('exports a semantic analyzer version', () => {
    expect(ANALYZER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
