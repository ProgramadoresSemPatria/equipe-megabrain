'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type FormEvent, useState } from 'react';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import { notifyError, notifySuccess } from '@/lib/notify';

type Field = 'name' | 'email' | 'password';
type FieldErrors = Partial<Record<Field, string>>;

const FIELDS: readonly Field[] = ['name', 'email', 'password'];

function isField(value: unknown): value is Field {
  return FIELDS.some((field) => field === value);
}

type Translate = ReturnType<typeof useTranslations<'Signup'>>;

/** Traduz o código de erro da API em mensagens (AUTH-02, AUTH-03); a tradução fica no web. */
function describeError(problem: Schemas['Problem'] | undefined, t: Translate) {
  const generic = { fields: {} as FieldErrors, form: t('errors.generic') };

  switch (problem?.code) {
    case 'EMAIL_TAKEN':
      // Mensagem única para não revelar quais e-mails já têm conta.
      return { fields: {} as FieldErrors, form: t('errors.emailTaken') };
    case 'PASSWORD_TOO_SHORT': {
      const min = problem.details?.minLength;
      return typeof min === 'number'
        ? { fields: { password: t('errors.passwordTooShort', { min }) }, form: null }
        : generic;
    }
    case 'VALIDATION_FAILED': {
      const reported = problem.details?.fields;
      const fields: FieldErrors = {};
      for (const entry of Array.isArray(reported) ? reported : []) {
        const field: unknown = entry?.field;
        if (isField(field)) {
          fields[field] =
            field === 'name'
              ? t('errors.invalidName')
              : field === 'email'
                ? t('errors.invalidEmail')
                : t('errors.invalidField');
        }
      }
      return Object.keys(fields).length > 0 ? { fields, form: null } : generic;
    }
    default:
      return generic;
  }
}

/** Campos obrigatórios vazios (AUTH-01): o web aponta todos de uma vez, sem esperar a ordem de validação da API. */
function validateRequired(values: Record<Field, string>, t: Translate): FieldErrors {
  const errors: FieldErrors = {};
  if (values.name.trim() === '') {
    errors.name = t('errors.invalidName');
  }
  if (values.email.trim() === '') {
    errors.email = t('errors.invalidEmail');
  }
  if (values.password === '') {
    errors.password = t('errors.passwordRequired');
  }
  return errors;
}

const INPUT_CLASS =
  'h-11 w-full rounded-control border bg-canvas px-4 text-small text-fg outline-none transition-colors placeholder:text-fg-faint focus:border-purple';

/** Formulário de cadastro (AUTH-01..03). A API valida o conteúdo; o web só confere os obrigatórios e mostra a resposta. Ao criar a conta, leva ao login. */
export function SignupForm({ next }: { next: string }) {
  const t = useTranslations('Signup');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    const data = new FormData(event.currentTarget);
    const value = (field: Field) => String(data.get(field) ?? '');

    const missing = validateRequired(
      { name: value('name'), email: value('email'), password: value('password') },
      t,
    );
    if (Object.keys(missing).length > 0) {
      setFieldErrors(missing);
      return;
    }

    setPending(true);
    setFieldErrors({});
    try {
      const { response, error } = await browserApi().POST('/v1/auth/signup', {
        body: { name: value('name'), email: value('email'), password: value('password') },
      });
      if (response.ok) {
        // O cadastro não abre sessão (AUTH-01): quem cria a conta entra pelo login, voltando para `next`.
        notifySuccess(t('created'));
        router.push(`/login?next=${encodeURIComponent(next)}`);
        return;
      }
      const described = describeError(error, t);
      setFieldErrors(described.fields);
      if (described.form) {
        notifyError(described.form);
      }
    } catch {
      notifyError(t('errors.generic'));
    }
    setPending(false);
  }

  const fields: { name: Field; type: string; autoComplete: string }[] = [
    { name: 'name', type: 'text', autoComplete: 'name' },
    { name: 'email', type: 'email', autoComplete: 'email' },
    { name: 'password', type: 'password', autoComplete: 'new-password' },
  ];

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
      {fields.map(({ name, type, autoComplete }) => {
        const error = fieldErrors[name];
        const messageId = `signup-${name}-message`;
        return (
          <div key={name} className="flex flex-col gap-2">
            <label htmlFor={`signup-${name}`} className="text-caption font-semibold text-fg-muted">
              {t(name)}
            </label>
            <input
              id={`signup-${name}`}
              name={name}
              type={type}
              autoComplete={autoComplete}
              aria-invalid={error ? true : undefined}
              aria-describedby={error || name === 'password' ? messageId : undefined}
              className={`${INPUT_CLASS} ${error ? 'border-fail' : 'border-card-border'}`}
            />
            {error ? (
              <p id={messageId} className="text-caption text-fail">
                {error}
              </p>
            ) : name === 'password' ? (
              <p id={messageId} className="text-caption text-fg-subtle">
                {t('passwordHint')}
              </p>
            ) : null}
          </div>
        );
      })}


      <button
        type="submit"
        disabled={pending}
        className="h-12 rounded-control bg-purple px-4 text-small font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? t('submitting') : t('submit')}
      </button>

      <p className="text-center text-small text-fg-muted">
        {t('haveAccount')}{' '}
        <Link href="/login" className="inline-block py-2 font-semibold text-lilac">
          {t('login')}
        </Link>
      </p>
    </form>
  );
}
