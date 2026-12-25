import { describe, expect, it } from 'vitest';
import { errors } from '../../copy';
import { formatSize, validateFile } from './validateFile';

const MB = 1024 * 1024;
const file = (name: string, size: number, type = '') =>
  new File([new Uint8Array(size)], name, { type });

describe('validateFile', () => {
  it('accepts PDF and text files by extension or by type', () => {
    expect(validateFile(file('Handbook.PDF', 10), MB)).toBeNull();
    expect(validateFile(file('notes.txt', 10), MB)).toBeNull();
    expect(validateFile(file('scan', 10, 'application/pdf'), MB)).toBeNull();
    expect(validateFile(file('readme', 10, 'text/plain'), MB)).toBeNull();
  });

  it('rejects other types, empty files and files over the limit', () => {
    expect(validateFile(file('photo.png', 10, 'image/png'), MB)).toBe(errors.unsupportedType);
    expect(validateFile(file('report.docx', 10), MB)).toBe(errors.unsupportedType);
    expect(validateFile(file('empty.txt', 0), MB)).toBe('“empty.txt” is empty.');
    expect(validateFile(file('big.pdf', MB + 1), MB)).toBe(errors.tooLarge);
  });

  it('formats sizes for people', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(2.5 * MB)).toBe('2.5 MB');
    expect(formatSize(10 * MB)).toBe('10 MB');
  });
});
