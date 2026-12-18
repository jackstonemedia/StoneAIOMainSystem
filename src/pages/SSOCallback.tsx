import { HandleSSOCallback } from '@clerk/react';
import { useNavigate } from 'react-router-dom';
import EnterpriseAuthLayout from '../components/layout/EnterpriseAuthLayout';
import { Loader2 } from 'lucide-react';
import { pendingAccessPath } from '../lib/accessApi';

export default function SSOCallback() {
  const navigate = useNavigate();
  const destination = pendingAccessPath() ?? '/crm';
  return (
    <EnterpriseAuthLayout>
      <div className="flex flex-col items-center justify-center py-12">
        <Loader2 className="w-8 h-8 text-white animate-spin mb-4" />
        <h2 className="text-xl font-semibold text-white">Authenticating...</h2>
        <p className="text-[#A3A3A3] text-sm mt-2">Please wait while we verify your account.</p>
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
