import { MAX_LOGO_BYTES, logoFileProblem } from './logo-file.util';

describe('logoFileProblem', () => {
  it('accepts a PNG or JPG of at most 1 MB', () => {
    expect(logoFileProblem({ type: 'image/png', size: 1000 })).toBeNull();
    expect(logoFileProblem({ type: 'image/jpeg', size: MAX_LOGO_BYTES })).toBeNull();
  });

  it('refuses another type or a larger file', () => {
    expect(logoFileProblem({ type: 'image/svg+xml', size: 1000 })).toBe(
      'Choose a PNG or JPG image.',
    );
    expect(logoFileProblem({ type: 'image/png', size: MAX_LOGO_BYTES + 1 })).toBe(
      'The image is larger than 1 MB.',
    );
  });
});
