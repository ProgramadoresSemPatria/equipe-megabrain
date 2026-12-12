'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  /** `id` do título do diálogo, para `aria-labelledby`. */
  labelledBy: string;
  /** Esc chama isto. `false` em `dismissible` (ex.: ação em andamento) desliga o Esc. */
  onClose: () => void;
  dismissible?: boolean;
  /** Elemento que recebe o foco ao abrir; sem ele, o primeiro foco possível do diálogo. */
  initialFocus?: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Diálogo modal sem dependências: foco preso (Tab e Shift+Tab circulam), Esc fecha de qualquer ponto,
 * o resto da página fica `inert` (sem foco, clique nem leitura por leitor de tela) e o foco volta
 * ao elemento que abriu o diálogo. Renderiza num portal no `body`, irmão do app.
 */
export function Modal({ labelledBy, onClose, dismissible = true, initialFocus, children }: ModalProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  // Sempre a versão mais nova dos callbacks, sem recriar os ouvintes a cada render.
  const latest = useRef({ onClose, dismissible });
  useEffect(() => {
    latest.current = { onClose, dismissible };
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = container.current;
    const inerted: Element[] = [];
    for (const sibling of Array.from(document.body.children)) {
      if (sibling !== root && !sibling.hasAttribute('inert')) {
        sibling.setAttribute('inert', '');
        inerted.push(sibling);
      }
    }

    const focusables = () => Array.from(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (initialFocus?.current ?? focusables()[0] ?? dialog.current)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (latest.current.dismissible) {
          latest.current.onClose();
        }
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (!dialog.current?.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      for (const element of inerted) {
        element.removeAttribute('inert');
      }
      if (opener?.isConnected) {
        opener.focus();
      }
    };
    // O foco inicial e o elemento de origem valem só para a abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div ref={container} className="fixed inset-0 z-70 flex items-center justify-center bg-black/70 p-4">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className="w-full max-w-130 rounded-card border border-card-border bg-card p-6 outline-none"
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
