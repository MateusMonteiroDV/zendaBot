import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, ArrowRight, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BrandMark from './BrandMark';

export default function Navbar() {
  const { isAuthenticated, user, logout, demoLogin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate('/dashboard');
    } catch {
      navigate('/login');
    } finally {
      setDemoLoading(false);
    }
  };

  const navLinkClass = (path) =>
    `text-sm font-medium transition-colors ${
      location.pathname === path
        ? 'text-zb-pine font-semibold underline decoration-zb-primary decoration-2 underline-offset-8'
        : 'text-zb-muted-ink hover:text-zb-ink'
    }`;

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-zb-border/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-4">
            <Link to="/" className="flex items-center gap-2.5 shrink-0">
              <BrandMark size={34} animated />
              <span className="font-display text-xl font-bold tracking-tight text-zb-pine">
                zendaBot
              </span>
            </Link>

            <nav aria-label="Primary" className="hidden md:flex items-center gap-8">
              <Link to="/" className={navLinkClass('/')}>
                Overview
              </Link>
              <Link to="/pricing" className={navLinkClass('/pricing')}>
                Plans
              </Link>
              <Link to="/about" className={navLinkClass('/about')}>
                How It Works
              </Link>
            </nav>

            <div className="hidden md:flex items-center gap-2.5">
              {isAuthenticated ? (
                <>
                  <Link
                    to="/dashboard"
                    className="zb-btn-pine inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-full"
                  >
                    <span>Dashboard ({user?.name ? user.name.split(' ')[0] : 'Workspace'})</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    onClick={logout}
                    className="zb-btn-ghost inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium hover:text-zb-danger rounded-full"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="zb-btn-ghost px-4 py-2 text-sm font-semibold text-zb-ink rounded-full"
                  >
                    Sign In
                  </Link>
                  <button
                    type="button"
                    onClick={handleDemo}
                    disabled={demoLoading}
                    className="zb-btn-pine inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-full disabled:opacity-60"
                  >
                    <span>{demoLoading ? 'Starting Demo…' : 'Try live demo'}</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-primary-nav"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="zb-btn-secondary md:hidden p-2 rounded-lg"
            >
              {mobileOpen ? (
                <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>

          {mobileOpen && (
            <div id="mobile-primary-nav" className="zb-mobile-drawer md:hidden py-4 border-t border-zb-border space-y-3">
              <div className="flex flex-col gap-1.5">
                <Link to="/" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-lg text-sm font-medium text-zb-ink hover:bg-zb-muted">
                  Overview
                </Link>
                <Link to="/pricing" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-lg text-sm font-medium text-zb-ink hover:bg-zb-muted">
                  Plans
                </Link>
                <Link to="/about" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-lg text-sm font-medium text-zb-ink hover:bg-zb-muted">
                  How It Works
                </Link>
              </div>
              <div className="pt-2 border-t border-zb-border flex flex-col gap-2">
                {isAuthenticated ? (
                  <Link
                    to="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="zb-btn-pine w-full text-center px-4 py-2.5 text-sm font-semibold rounded-full"
                  >
                    Open Dashboard
                  </Link>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => { setMobileOpen(false); handleDemo(); }}
                      disabled={demoLoading}
                      className="zb-btn-pine w-full px-4 py-2.5 text-sm font-semibold rounded-full"
                    >
                      {demoLoading ? 'Starting Demo…' : 'Try live demo'}
                    </button>
                    <Link
                      to="/login"
                      onClick={() => setMobileOpen(false)}
                      className="zb-btn-secondary w-full text-center px-4 py-2.5 text-sm font-semibold rounded-full"
                    >
                      Sign In
                    </Link>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </header>
    </>
  );
}
