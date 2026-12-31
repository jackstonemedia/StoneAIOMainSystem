import { useCallback, useRef, useState } from 'react';
import { useToast } from '../components/ui/Toast';
import { channelConnectionsApi } from '../lib/api/conversations';
import { extractApiError } from '../lib/apiClient';

/**
 * Plain-language message for a failed Gmail connect start.
 * GMAIL_NOT_CONFIGURED (server OAuth env missing) must read as an honest
 * "not switched on yet", never a raw server error — and never silence.
 */
export function gmailConnectErrorMessage(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'GMAIL_NOT_CONFIGURED') {
    return 'Gmail connect is not switched on yet on this server, so there is nothing to authorize. You can keep using Stone AIO and connect Gmail later in Settings once it is enabled.';
  }
  const message = extractApiError(err);
  return message && message !== 'An unexpected error occurred'
    ? message
    : 'Gmail connect could not start. Please try again, or connect later in Settings.';
}

/**
 * Shared Connect Gmail action for every surface (Settings, Outreach
 * mailboxes, Conversations channels, Inbox connect modal, builder).
 *
 * Before this hook each button called channelConnectionsApi.connectGmail()
 * with no catch: when the API returned GMAIL_NOT_CONFIGURED the promise
 * rejected unhandled and clicking Connect Gmail visibly did nothing.
 * Now every surface gets a loading/disabled state while starting and a
 * visible error toast on failure. On success the browser navigates to
 * Google's consent screen.
 */
export function useConnectGmail() {
  const { toast } = useToast();
  const [connectingGmail, setConnectingGmail] = useState(false);
  const inFlight = useRef(false);

  const connectGmail = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setConnectingGmail(true);
    try {
      await channelConnectionsApi.connectGmail();
      // Success = browser is navigating to Google; keep the button in its
      // loading state so it cannot be double-clicked during the redirect.
    } catch (err) {
      toast('error', 'Could not connect Gmail', gmailConnectErrorMessage(err));
      inFlight.current = false;
      setConnectingGmail(false);
    }
  }, [toast]);

  return { connectGmail, connectingGmail };
}
