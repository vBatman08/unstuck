// Tiny class-name joiner used by the ui components: cx('a', cond && 'b') => 'a b'.
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}
