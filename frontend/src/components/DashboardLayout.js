import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  MessageSquareText,
  CalendarDays,
  Smartphone,
  Settings,
  ArrowLeft,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BrandMark from './BrandMark';

export default function DashboardLayout({ activeTab, setActiveTab, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'simulator', label: 'Reception Chat', icon: MessageSquareText },
    { id: 'appointments', label: 'Schedule & Slots', icon: CalendarDays },
    { id: 'whatsapp', label: 'WhatsApp Channel', icon: Smartphone },
    { id: 'settings', label: 'Calendar Settings', icon: Settings },
  ];

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="flex h-screen bg-zb-bg text-zb-ink overflow-hidden">
      <a href="#dashboard-main" className="skip-link">
        Skip to workspace content
      </a>

      {/* Desktop Deep Pine Rail */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-zb-pine text-white shrink-0">
        <div className="h-16 flex items-center px-5 border-b border-white/10 justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandMark inverse size={32} />
            <span className="font-display text-lg font-bold tracking-tight">zendaBot</span>
          </Link>
        </div>

        <div className="p-3.5 mx-3 my-3 bg-zb-pine-soft rounded-xl border border-white/10 flex items-center gap-3">
          <div className="h-9 w-9 rounded-full bg-zb-primary flex items-center justify-center font-bold text-white text-sm shrink-0">
            {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{user?.name || 'Workspace'}</p>
            <p className="text-[11px] text-emerald-100/75 truncate">{user?.email}</p>
          </div>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 px-3 space-y-1 overflow-y-auto pt-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-zb-primary text-white'
                    : 'text-emerald-100/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1">
          <Link
            to="/"
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-emerald-100/80 hover:text-white rounded-lg hover:bg-white/10 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Back to Public Site</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-200 hover:text-white hover:bg-red-500/20 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 bg-zb-surface border-b border-zb-border px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open workspace navigation"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 text-zb-ink hover:bg-zb-muted rounded-lg border border-zb-border"
            >
              <Menu className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <h1 className="font-display text-lg font-bold text-zb-pine tracking-tight">
              {activeLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2 px-3 py-1 bg-zb-bg border border-zb-border rounded-full text-xs text-zb-muted-ink">
            <span className="h-2 w-2 rounded-full bg-zb-primary" aria-hidden="true"></span>
            <span className="font-medium text-zb-ink truncate max-w-[160px]">{user?.name || 'Workspace'}</span>
          </div>
        </header>

        {mobileMenuOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            className="lg:hidden fixed inset-0 z-50 bg-zb-pine/50 backdrop-blur-sm flex"
          >
            <div className="w-72 bg-zb-pine text-white h-full p-4 flex flex-col justify-between overscroll-contain overflow-y-auto">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-white/10">
                  <span className="font-display font-bold text-lg">zendaBot</span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation"
                    className="p-1.5 text-emerald-100 hover:text-white rounded-lg"
                  >
                    <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
                <nav className="mt-4 space-y-1.5">
                  {navItems.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveTab(id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        activeTab === id ? 'bg-zb-primary text-white' : 'text-emerald-100/80 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </nav>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2.5 text-sm text-red-200 font-medium text-left px-3 rounded-lg hover:bg-red-500/20"
              >
                Sign Out
              </button>
            </div>
            <div className="flex-1" onClick={() => setMobileMenuOpen(false)}></div>
          </div>
        )}

        <main id="dashboard-main" className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-zb-bg">
          {children}
        </main>
      </div>
    </div>
  );
}
