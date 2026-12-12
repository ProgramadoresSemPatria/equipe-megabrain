'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { CloseIcon, MenuIcon } from './icons';
import { LogoutButton } from './logout-button';

interface ShellFrameProps {
  /** Link com a logo: fica no topo do menu e, no celular, também na barra do topo. */
  brand: ReactNode;
  /** Navegação do menu lateral. */
  nav: ReactNode;
  children: ReactNode;
}

const MAIN_ID = 'main-content';

/** Foca o `<main>` sem mudar o hash da URL (o App Router trata o `#` como navegação). */
function focusMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById(MAIN_ID)?.focus();
}

/**
 * Moldura comum das telas logadas e do admin. A partir de `md` o menu fica fixo ao lado, como no
 * design (design/exports/); abaixo disso ele vira uma gaveta que abre pela direita, do mesmo lado do botão da
 * barra do topo (a logo fica à esquerda), para o conteúdo usar a largura toda do celular.
 */
export function ShellFrame({ brand, nav, children }: ShellFrameProps) {
  const t = useTranslations('Shell');
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    closeButton.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        openButton.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Escolher um destino fecha a gaveta: a navegação do App Router não remonta a moldura.
  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest('a')) {
      setOpen(false);
    }
  }

  return (
    <div className="min-h-screen md:flex">
      <a
        href={`#${MAIN_ID}`}
        onClick={focusMain}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-60 focus:rounded-control focus:bg-purple focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-fg"
      >
        {t('skipToContent')}
      </a>
      {open ? (
        <div aria-hidden="true" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/70 md:hidden" />
      ) : null}
      <aside
        id={menuId}
        data-state={open ? 'open' : 'closed'}
        onClick={closeOnLink}
        className={`fixed inset-y-0 right-0 z-50 flex w-62 flex-col gap-8 border-l border-line bg-sidebar px-4 py-5 transition-[translate,visibility] duration-200 motion-reduce:transition-none md:sticky md:top-0 md:right-auto md:left-0 md:visible md:h-screen md:shrink-0 md:translate-x-0 md:border-r md:border-l-0 ${
          open ? 'visible translate-x-0' : 'invisible translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          {brand}
          <button
            ref={closeButton}
            type="button"
            onClick={() => {
              setOpen(false);
              openButton.current?.focus();
            }}
            aria-label={t('closeMenu')}
            className="flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-option hover:text-fg md:hidden"
          >
            <CloseIcon />
          </button>
        </div>
        {nav}
        <div className="mt-auto">
          <LogoutButton />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-17 shrink-0 items-center gap-2 border-b border-line px-2 md:px-8">
          <div className="md:hidden">{brand}</div>
          <button
            ref={openButton}
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('openMenu')}
            aria-expanded={open}
            aria-controls={menuId}
            className="ml-auto flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-option hover:text-fg md:hidden"
          >
            <MenuIcon />
          </button>
        </header>
        {/* No celular, o fim da página fica acima do selo fixo "Modo demo" (DemoBadge). */}
        <main id={MAIN_ID} tabIndex={-1} className="flex-1 px-4 pt-6 pb-20 outline-none md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
