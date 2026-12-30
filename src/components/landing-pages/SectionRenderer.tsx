/**
 * Shared landing-page section renderer (Wave 1 item 1.1).
 * Used by the editor preview (Slice 2) AND the public page (Slice 3) so
 * what the user sees while editing is what visitors get.
 *
 * `preview` renders the form disabled with a "Form preview" note and skips
 * submit handling. Pass `onSubmit` for the live public form.
 */
import { useState } from 'react';
import { scrollBehavior } from '../../lib/reducedMotion';
import type { PageSection } from '../../types';
import { hasFormSection } from '../../lib/landingPageSections';
import { Button, TextAreaField, TextField } from '../shared';

export interface FormAnswers {
  name: string;
  email: string;
  phone: string;
  message: string;
}

interface RendererProps {
  sections: PageSection[];
  preview?: boolean;
  onSubmit?: (answers: FormAnswers) => Promise<void>;
}

function str(config: Record<string, unknown>, key: string): string {
  const v = config[key];
  return typeof v === 'string' ? v : '';
}

function scrollToForm() {
  document.getElementById('lp-form')?.scrollIntoView({ behavior: scrollBehavior() });
}

function SectionForm({
  section,
  preview,
  onSubmit,
}: {
  section: PageSection;
  preview: boolean;
  onSubmit?: (answers: FormAnswers) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<FormAnswers>({ name: '', email: '', phone: '', message: '' });
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const set = (key: keyof FormAnswers) => (e: { target: { value: string } }) =>
    setAnswers((a) => ({ ...a, [key]: e.target.value }));

  const submit = async () => {
    if (!onSubmit) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setError('');
    setSending(true);
    try {
      await onSubmit({ ...answers, email: answers.email.trim() });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <section id="lp-form" className="py-10 px-4 sm:px-6 text-center">
        <h2 className="text-page font-semibold mb-2">Thank you</h2>
        <p className="text-body-lg text-[var(--text-muted)]">We have your details and will be in touch.</p>
      </section>
    );
  }

  const inputCls = 'h-11 px-3.5 text-body-lg';
  return (
    <section id="lp-form" className="py-10 px-4 sm:px-6">
      <h2 className="text-page font-semibold text-center mb-6">{str(section.config, 'heading') || 'Get in touch'}</h2>
      <div className="max-w-md mx-auto flex flex-col gap-3">
        <TextField className={inputCls} placeholder="Your name" aria-label="Your name" autoComplete="name" value={answers.name} onChange={set('name')} disabled={preview} />
        <TextField className={inputCls} placeholder="Email address *" aria-label="Email address" autoComplete="email" type="email" value={answers.email} onChange={set('email')} disabled={preview} />
        <TextField className={inputCls} placeholder="Phone (optional)" aria-label="Phone (optional)" autoComplete="tel" type="tel" value={answers.phone} onChange={set('phone')} disabled={preview} />
        <TextAreaField className="px-3.5 py-2.5 text-body-lg" placeholder="Message (optional)" aria-label="Message (optional)" rows={3} value={answers.message} onChange={set('message')} disabled={preview} />
        {error && <p role="alert" className="text-body text-[var(--ds-danger)]">{error}</p>}
        <Button
          variant="primary"
          className="h-11 px-4 text-body-lg w-full"
          disabled={preview || sending}
          onClick={submit}
        >
          {preview ? 'Form preview' : sending ? 'Sending…' : str(section.config, 'buttonText') || 'Submit'}
        </Button>
        {preview && <p className="text-[var(--text-muted)] text-body text-center">This form is a preview — it does not submit while editing.</p>}
      </div>
    </section>
  );
}

export default function SectionRenderer({ sections, preview = false, onSubmit }: RendererProps) {
  const showFormButtons = hasFormSection(sections);
  return (
    <div className="w-full bg-[var(--bg)] text-[var(--text-main)]">
      {sections.map((section) => {
        switch (section.type) {
          case 'hero':
            return (
              <section key={section.id} className="py-14 px-4 sm:px-6 text-center">
                <h1 className="text-[28px] leading-tight font-semibold tracking-tight mb-3">{str(section.config, 'heading')}</h1>
                {str(section.config, 'subheading') && (
                  <p className="text-body-lg text-[var(--text-muted)] leading-relaxed max-w-xl mx-auto mb-7">{str(section.config, 'subheading')}</p>
                )}
                {showFormButtons && str(section.config, 'buttonText') && (
                  <Button variant="primary" className="h-11 px-5 text-body-lg" onClick={scrollToForm}>
                    {str(section.config, 'buttonText')}
                  </Button>
                )}
              </section>
            );
          case 'text':
            return (
              <section key={section.id} className="py-10 px-4 sm:px-6">
                <div className="max-w-xl mx-auto">
                  {str(section.config, 'heading') && (
                    <h2 className="text-page font-semibold mb-3">{str(section.config, 'heading')}</h2>
                  )}
                  <p className="text-body-lg text-[var(--text-muted)] leading-relaxed whitespace-pre-wrap">{str(section.config, 'body')}</p>
                </div>
              </section>
            );
          case 'image': {
            const src = str(section.config, 'src');
            if (!src) {
              return preview ? (
                <section key={section.id} className="py-10 px-6">
                  <div className="max-w-xl mx-auto border border-dashed border-[var(--border)] rounded-[var(--radius-panel)] p-8 text-center text-body-lg text-[var(--text-muted)]">
                    Image section — add an image URL in the editor.
                  </div>
                </section>
              ) : null;
            }
            return (
              <section key={section.id} className="py-10 px-4 sm:px-6">
                <figure className="max-w-xl mx-auto">
                  <img src={src} alt={str(section.config, 'alt')} className="w-full rounded-[var(--radius-panel)]" />
                  {str(section.config, 'caption') && (
                    <figcaption className="text-[var(--text-muted)] text-body text-center mt-2">{str(section.config, 'caption')}</figcaption>
                  )}
                </figure>
              </section>
            );
          }
          case 'form':
            return <SectionForm key={section.id} section={section} preview={preview} onSubmit={onSubmit} />;
          case 'cta':
            return (
              <section key={section.id} className="py-12 px-4 sm:px-6 text-center border-t border-[var(--border)]">
                <h2 className="text-page font-semibold mb-5">{str(section.config, 'heading')}</h2>
                {showFormButtons && str(section.config, 'buttonText') && (
                  <Button variant="primary" className="h-11 px-5 text-body-lg" onClick={scrollToForm}>
                    {str(section.config, 'buttonText')}
                  </Button>
                )}
              </section>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
