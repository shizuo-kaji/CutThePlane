import { useCallback } from 'react';
import type { MoveError } from '../core/types';
import type { Locale } from '../core/serialization';
import { useGameStore } from '../hooks/useGameStore';
import { en } from './en';
import type { TranslationKey } from './en';
import { ja } from './ja';

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = { en, ja };

export type { Locale, TranslationKey };

export function detectInitialLocale(): Locale {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    if (navigator.language.toLowerCase().startsWith('ja')) return 'ja';
  }
  return 'en';
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[locale] ?? en;
  let template: string = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

export function translateMoveError(locale: Locale, error: MoveError): string {
  const key = `error.${error.code}` as TranslationKey;
  return translate(locale, key);
}

export function useT() {
  const locale = useGameStore((s) => s.locale);
  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );
  const tError = useCallback(
    (error: MoveError) => translateMoveError(locale, error),
    [locale],
  );
  return { locale, t, tError };
}
