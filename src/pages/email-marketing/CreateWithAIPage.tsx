import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from '../../components/shared/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ProfileForm, { profileToFormValues, type ProfileFormValues } from '../../components/email-marketing/ProfileForm';
import InterviewFlow from '../../components/email-marketing/InterviewFlow';
import { getProfile, saveProfile } from '../../lib/createWithAiApi';
import { createWithAiCopy } from '../../lib/createWithAiCopy';
import { extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { EmptyState } from '../../components/shared/panels';

export default function CreateWithAIPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: ['create-with-ai', 'profile'],
    queryFn: getProfile,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['create-with-ai', 'profile'] });

  const save = async (values: ProfileFormValues) => {
    setSaving(true);
    setServerErrors({});
    try {
      await saveProfile(values);
      toast('success', createWithAiCopy.profile.buttons.saved);
      refresh();
    } catch (err) {
      const e = err as { response?: { data?: { fields?: Record<string, string> } } };
      const fields = e?.response?.data?.fields;
      if (fields) setServerErrors(fields);
      toast('error', 'Could not save profile', extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return <PageFrame title="Create with AI"><p className="px-4 py-10 text-body text-[var(--text-muted)]">Loading…</p></PageFrame>;
  }
  if (error) {
    return (
      <PageFrame title="Create with AI">
        <EmptyState title="Could not load your Business Profile" description={extractApiError(error)}
          action={<Button onClick={() => refresh()}>Retry</Button>} />
      </PageFrame>
    );
  }

  const profile = data?.profile || null;

  // When no profile exists yet: Utilize the whole entire page with full-page expansive layout
  if (!profile) {
    return (
      <PageFrame title="Create with AI" count="First, your Business Profile">
        <div className="flex-1 overflow-y-auto min-h-0">
          <ProfileForm initial={profileToFormValues(null)} onSave={save} saving={saving} serverErrors={serverErrors} />
        </div>
      </PageFrame>
    );
  }

  // Profile exists: step-by-step AI flow on the assistant-thread background
  // (#1E1E1E). Slim toolbar: back link + title only. The step indicator
  // ("Step 1 of 3 — …") lives in InterviewFlow, which owns the step state.
  // Profile editing lives at /email-marketing/profile (sidebar now).
  return (
    <PageFrame
      title="Create with AI"
      count="Audience → Design → Review and send"
      mainAction={<Button icon={<ArrowLeft className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/campaigns')}>Campaigns</Button>}
    >
      {/* Step flow body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <InterviewFlow
          profile={profile}
          onSaveProfile={save}
          saving={saving}
          serverErrors={serverErrors}
        />
      </div>
    </PageFrame>
  );
}
