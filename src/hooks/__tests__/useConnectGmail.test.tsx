/**
 * Connect Gmail must never fail silently (Jack, 2026-12-31: clicking
 * Connect Gmail did nothing). The shared hook toasts a plain-language
 * error and clears its loading state so the button can be retried.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, screen } from '@testing-library/react';
import { ToastProvider } from '../../components/ui/Toast';
import { useConnectGmail, gmailConnectErrorMessage } from '../useConnectGmail';
import { channelConnectionsApi } from '../../lib/api/conversations';

vi.mock('../../lib/api/conversations', () => ({
  channelConnectionsApi: { connectGmail: vi.fn() },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <ToastProvider>{children}</ToastProvider>
);

describe('gmailConnectErrorMessage', () => {
  it('GMAIL_NOT_CONFIGURED → plain not-switched-on message', () => {
    const err = Object.assign(new Error('whatever'), { code: 'GMAIL_NOT_CONFIGURED' });
    expect(gmailConnectErrorMessage(err)).toContain('not switched on yet');
  });

  it('other errors surface their message', () => {
    expect(gmailConnectErrorMessage(new Error('Network down'))).toBe('Network down');
  });
});

describe('useConnectGmail', () => {
  beforeEach(() => vi.clearAllMocks());

  it('failure toasts visibly and clears loading (no silent dead click)', async () => {
    vi.mocked(channelConnectionsApi.connectGmail).mockRejectedValue(
      Object.assign(new Error('Gmail connect is not switched on yet.'), { code: 'GMAIL_NOT_CONFIGURED' }),
    );
    const { result } = renderHook(() => useConnectGmail(), { wrapper });
    await act(async () => { await result.current.connectGmail(); });
    expect(screen.getByText('Could not connect Gmail')).toBeTruthy();
    expect(screen.getByText(/not switched on yet on this server/)).toBeTruthy();
    expect(result.current.connectingGmail).toBe(false);
  });

  it('success keeps loading state (browser is redirecting to Google)', async () => {
    vi.mocked(channelConnectionsApi.connectGmail).mockResolvedValue(undefined as never);
    const { result } = renderHook(() => useConnectGmail(), { wrapper });
    await act(async () => { await result.current.connectGmail(); });
    expect(result.current.connectingGmail).toBe(true);
  });
});
