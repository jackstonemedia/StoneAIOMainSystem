import { HandleSSOCallback } from '@clerk/react';
import { useNavigate } from 'react-router-dom';
import EnterpriseAuthLayout from '../components/layout/EnterpriseAuthLayout';
import { Loader2 } from '../components/shared/icons';
import { pendingAccessPath } from '../lib/accessApi';

export default function SSOCallback() {
  const navigate = useNavigate();
  const destination = pendingAccessPath() ?? '/crm';
  return (
    <EnterpriseAuthLayout>
      <div className="flex flex-col items-center justify-center py-12">
        <Loader2 className="w-6 h-6 text-[var(--text-muted)] animate-spin mb-4" />
        <h2 className="text-title font-semibold">Authenticating…</h2>
        <p className="text-body-lg text-[var(--text-muted)] mt-2">Please wait while we verify your account.</p>
        <HandleSSOCallback
          navigateToApp={({ decorateUrl }) => {
            const url = decorateUrl(destination);
            if (url.startsWith('http')) window.location.href = url;
            else navigate(url, { replace: true });
          }}
          navigateToSignIn={() => navigate('/login', { replace: true })}
          navigateToSignUp={() => navigate('/signup', { replace: true })}
        />
      </div>
    </EnterpriseAuthLayout>
  );
}
