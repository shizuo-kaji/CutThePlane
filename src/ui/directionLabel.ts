import type { Direction } from '../core';
import type { Locale } from '../core/serialization';
import { translate } from '../i18n';

export function directionLabel(direction: Direction, locale: Locale = 'en'): string {
  if (!direction.dy) return translate(locale, 'dir.horizontal');
  if (!direction.dx) return translate(locale, 'dir.vertical');
  return translate(locale, 'dir.slope', { dy: direction.dy, dx: direction.dx });
}
