/**
 * Business Profile page — full profile management (Milestone 1).
 * Route: /email-marketing/profile
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ProfileForm, { profileToFormValues, type ProfileFormValues } from '../../components/email-marketing/ProfileForm';
import MyBestEmails from '../../components/email-marketing/MyBestEmails';
import { getProfile, saveProfile } from '../../lib/createWithAiApi';
import { createWithAiCopy } from '../../lib/createWithAiCopy';
import { extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { EmptyState } from '../../components/shared/panels';

export default function BusinessProfilePage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: ['create-with-ai', 'profile'],
    queryFn: getProfile,
  });

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['create-with-ai', 'profile'] });
  }, [qc]);

  useEffect(() => {
    setServerErrors({});
  }, [data?.profile?.updatedAt]);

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

  if (isLoading) return <PageFrame title="Profile"><p className="px-4 py-10 text-body text-[var(--text-muted)]">Loading profile…</p></PageFrame>;
  if (error) return <PageFrame title="Profile"><EmptyState title="Could not load profile" description={extractApiError(error)} /></PageFrame>;

  return (
    <PageFrame title="Profile" count="Sender identity, postal address, and writing samples">
      <div className="flex-1 overflow-y-auto min-h-0 pb-12">
      <div className="w-full">
        <ProfileForm
          initial={profileToFormValues(data?.profile || null)}
          onSave={save}
          saving={saving}
          serverErrors={serverErrors}
        />

        {data?.profile && (
          <div className="w-full max-w-5xl mx-auto px-4 mt-4 pt-4 border-t border-[var(--border)]">
            <MyBestEmails samples={data.samples} onRefresh={refresh} />
          </div>
        )}
        {!data?.profile && (
          <p className="text-body text-text-muted mt-4 text-center">
            Save your profile first — writing samples attach to it afterwards.
          </p>
        )}
      </div>
      </div>
    </PageFrame>
  );
}
