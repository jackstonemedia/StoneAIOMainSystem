import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, CheckCircle2, AlertCircle, Copy, Check, Loader2 } from '../../../components/shared/icons';
import { inboxApi } from '../../../lib/api/inbox';
import type { InboxChannel } from '../../../lib/api/inbox';
import { useToast } from '../../../components/ui/Toast';

// Live chat (website widget) settings — Tier 3 Tranche A, Fix 13.
//
// POST /inbox/provision used to have no caller at all: a fresh workspace
// had no live-chat channel and no way to get one, and the embed snippet
// route's only caller was the archived inbox. This page is the caller:
// the toggle provisions the workspace (idempotent), enables the channel,
// and shows the embed snippet. Turning it off disables the channel, and
// the widget middleware then answers 401 for that token — the widget
// genuinely stops, it doesn't just hide the toggle.
export default function ConversationsLiveChatSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const { data: provision, isLoading: loadingProvision } = useQuery({
    queryKey: ['inbox', 'provision'],
    queryFn: () => inboxApi.getProvisionStatus(),
  });
  const { data: channels = [], isLoading: loadingChannels } = useQuery<InboxChannel[]>({
    queryKey: ['inbox', 'channels'],
    queryFn: () => inboxApi.listChannels(),
  });

  const liveChatChannel = channels.find(c => c.channelType === 'live_chat');
  const enabled = !!provision?.provisioned && !!liveChatChannel?.isEnabled;

  const { data: embed, isLoading: loadingEmbed } = useQuery({
    queryKey: ['inbox', 'channels', liveChatChannel?.id, 'embed'],
    queryFn: () => inboxApi.getEmbedCode(liveChatChannel!.id),
    enabled: !!liveChatChannel?.id && enabled,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['inbox', 'provision'] });
    qc.invalidateQueries({ queryKey: ['inbox', 'channels'] });
  };

  const toggle = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) {
        await inboxApi.provision();
        const fresh = await inboxApi.listChannels();
        const channel = fresh.find(c => c.channelType === 'live_chat');
        if (!channel) {
          await inboxApi.createChannel({
            name: 'Support Chat',
            channelType: 'live_chat',
            welcomeMessage: 'Welcome! How can we help you today?',
            awayMessage: "Our team is away. We'll get back to you soon.",
          });
        } else if (!channel.isEnabled) {
          await inboxApi.updateChannel(channel.id, { isEnabled: true });
        }
      } else if (liveChatChannel) {
        await inboxApi.updateChannel(liveChatChannel.id, { isEnabled: false });
      }
    },
    onSuccess: (_, next) => {
      invalidate();
      toast('success', next ? 'Live chat enabled' : 'Live chat disabled');
    },
    onError: () => toast('error', 'Could not change live chat. Please try again.'),
  });

  const copyEmbed = async () => {
    if (!embed?.html) return;
    try {
      await navigator.clipboard.writeText(embed.html);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('error', 'Could not copy. Select the code and copy it manually.');
    }
  };

  if (loadingProvision || loadingChannels) {
    return (
      <div className="flex items-center gap-2 text-[13px] text-text-muted">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading live chat settings…
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-[18px] font-bold text-text-main">Live Chat</h2>
        <p className="text-[13px] text-text-muted leading-relaxed mt-1">
          Show a chat widget on your website so visitors can message you. Chats arrive in
          Conversations under the Live chat tab, where your team answers them.
        </p>
      </div>

      <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-surface-hover text-text-muted flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[13px] font-semibold text-text-main">Enable live chat</p>
              <p className="text-[11px] text-text-muted mt-0.5 flex items-center gap-1.5">
                {enabled ? (
                  <><CheckCircle2 className="w-3 h-3 text-green" /><span className="text-green font-medium">Live — the widget answers on your site</span></>
                ) : (
                  <><AlertCircle className="w-3 h-3 text-text-muted" /><span>Off — visitors see no widget</span></>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={() => toggle.mutate(!enabled)}
            disabled={toggle.isPending}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-50 ${enabled ? 'bg-text-main' : 'bg-surface-hover border border-border'}`}
            aria-label={enabled ? 'Disable live chat' : 'Enable live chat'}
          >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full shadow transition-transform ${enabled ? 'translate-x-5 bg-bg' : 'translate-x-0 bg-text-muted'}`} />
          </button>
        </div>

        {enabled && liveChatChannel && (
          <div className="border-t border-border p-4 space-y-4 bg-bg">
            <div>
              <p className="text-[11px] font-semibold text-text-muted mb-1">Channel</p>
              <p className="text-[13px] font-semibold text-text-main">{liveChatChannel.name}</p>
              {liveChatChannel.welcomeMessage && (
                <p className="text-[12px] text-text-muted mt-0.5">Visitors see: “{liveChatChannel.welcomeMessage}”</p>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-text-muted">Embed on your website</label>
                <button
                  onClick={copyEmbed}
                  disabled={!embed?.html}
                  className="flex items-center gap-1.5 px-2.5 btn-primary h-8 rounded-full text-[12px] font-semibold disabled:opacity-50 transition-colors"
                >
                  {copied ? <><Check className="w-3.5 h-3.5" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy code</>}
                </button>
              </div>
              <textarea
                readOnly
                value={loadingEmbed ? 'Loading embed code…' : (embed?.html ?? '')}
                rows={9}
                className="input-luxury text-[12px] font-mono resize-none"
              />
              <p className="text-[11px] text-text-muted mt-1.5">
                Paste this just before the closing <code>&lt;/body&gt;</code> tag on every page where
                the widget should appear. Turning live chat off above stops the widget from answering.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
