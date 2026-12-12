import type { Request } from 'express';

export type Locale = 'pt' | 'en';

const DEFAULT_LOCALE: Locale = 'en';

/**
 * Idioma pelo `Accept-Language` (I18N-01, I18N-02), igual ao web: vale a tag de maior peso `q`
 * (sem `q` é 1; empate pela ordem do header; `q=0` e `q` inválido são ignorados). `pt*` é português;
 * qualquer outra tag, ou header ausente ou vazio, cai no padrão inglês.
 */
export function resolveLocale(acceptLanguage: string | undefined): Locale {
  const preferred = (acceptLanguage ?? '')
    .split(',')
    .map((entry, index) => {
      const [tag = '', ...params] = entry.trim().split(';');
      const qParam = params.find((param) => param.trim().toLowerCase().startsWith('q='));
      const q = qParam ? Number(qParam.trim().slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isNaN(q) ? 0 : q, index };
    })
    .filter((entry) => entry.tag !== '' && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)[0];

  return preferred?.tag.startsWith('pt') ? 'pt' : DEFAULT_LOCALE;
}

export const localeOf = (req: Request): Locale => resolveLocale(req.headers['accept-language']);
