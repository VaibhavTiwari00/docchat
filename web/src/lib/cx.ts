/** Joins class names and skips empty ones: cx('a', isOpen && 'b') gives 'a b' or 'a'. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
