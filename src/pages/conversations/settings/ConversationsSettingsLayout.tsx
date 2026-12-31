import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Mail, MessageSquare, MessagesSquare, Tag, ArrowLeft } from '../../../components/shared/icons';

const tabs = [
  { to: '/conversations/settings/channels', label: 'Channels', icon: Mail },
  { to: '/conversations/settings/live-chat', label: 'Live Chat', icon: MessagesSquare },
  { to: '/conversations/settings/templates', label: 'Templates', icon: MessageSquare },
  { to: '/conversations/settings/tags', label: 'Tags', icon: Tag },
];

export default function ConversationsSettingsLayout() {
  const navigate = useNavigate();
  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-bg">
      {/* Header */}
      <div className="h-[57px] border-b border-border bg-surface flex flex-wrap items-center px-4 md:px-6 gap-x-4 gap-y-1 shrink-0">
        <button
          onClick={() => navigate('/conversations')}
          className="flex items-center gap-2 text-text-muted hover:text-text-main transition-colors text-[13px] font-medium"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Conversations
        </button>
        <div className="w-px h-5 bg-border" />
        <h1 className="text-[14px] font-bold text-text-main">Conversations Settings</h1>
      </div>

      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Left nav */}
        <div className="md:w-[220px] shrink-0 border-b md:border-b-0 md:border-r border-border bg-surface p-3 overflow-x-auto">
          <nav className="flex md:flex-col gap-0.5">
            {tabs.map(t => (
              <NavLink
                key={t.to}
                to={t.to}
                end
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-[7px] rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-surface-hover text-text-main'
                      : 'text-text-muted hover:bg-surface-hover hover:text-text-main'
                  }`
                }
              >
                <t.icon className="w-4 h-4 shrink-0" />
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8"><div className="mx-auto w-full max-w-[860px]">
          <Outlet />
        </div></div>
      </div>
    </div>
  );
}
