import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Sparkles, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BrandMark from '../../components/BrandMark';
import { GOOGLE_AUTH_URL } from '../../services/api';

export default function Login() {
  const { login, demoLogin, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const oauthState = params.get('oauth');
    if (oauthState === 'unconfigured') {
      setInfo('Google sign-in is not enabled on this workspace yet. Use 1-Click Live Demo or Email sign-in below.');
    } else if (oauthState === 'error' || oauthState === 'expired' || oauthState === 'unverified') {
      setError('Google sign-in could not be completed. Please try again or use Email / Live Demo.');
    }

    if (window.location.hash.startsWith('#oauth_token=')) {
      const rawToken = window.location.hash.slice('#oauth_token='.length);
      window.history.replaceState(null, '', window.location.pathname);
      let token = '';
      try {
        token = decodeURIComponent(rawToken).trim();
      } catch {
        setError('Invalid Google sign-in token.');
        return;
      }
      if (!token) {
        setError('Invalid Google sign-in token.');
        return;
      }
      loginWithToken(token)
        .then(() => navigate('/dashboard', { replace: true }))
        .catch(() => setError('Failed to verify Google session token.'));
    }
  }, [location.search, loginWithToken, navigate]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(formData.email, formData.password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Authentication failed. Please check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to launch demo workspace.');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>Sign In | zendaBot</title>
        <meta name="description" content="Sign in to zendaBot to manage your AI scheduling workspace" />
      </Helmet>

      <div className="min-h-screen bg-zb-bg text-zb-ink grid grid-cols-1 lg:grid-cols-12">
        {/* Left Brand & Proof Column */}
        <aside className="lg:col-span-5 bg-zb-pine text-white p-8 sm:p-12 flex flex-col justify-between">
          <div>
            <Link to="/" className="inline-flex items-center gap-2 text-xs font-medium text-emerald-200 hover:text-white transition-colors">
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to overview</span>
            </Link>

            <div className="mt-10 flex items-center gap-3">
              <BrandMark inverse size={40} />
              <span className="font-display text-2xl font-bold tracking-tight">zendaBot</span>
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight mt-8 leading-tight">
              24/7 reception backed by real-time availability.
            </h1>
            <p className="text-sm text-emerald-100/80 mt-3 leading-relaxed">
              Explore the BrightSmile Dental Clinic demo in one click, or sign in with Google to
              manage your business hours, receptionist, and bookings.
            </p>
          </div>

          <ul className="space-y-3 text-xs text-emerald-100/90 mt-10 pt-8 border-t border-white/15">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Instant availability checks &amp; booking confirmations</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Automatic conflict protection across every time slot</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Real-time schedule updates &amp; client self-service</span>
            </li>
          </ul>
        </aside>

        {/* Right Form Column */}
        <main className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12">
          <div className="w-full max-w-md bg-zb-surface border border-zb-border rounded-2xl p-8">
            <h2 className="font-display text-2xl font-bold text-zb-pine">Sign in to workspace</h2>
            <p className="text-sm text-zb-muted-ink mt-1 mb-6">
              Jump right into the demo or use your Google or email account.
            </p>

            <div className="space-y-3 mb-6">
              <button
                type="button"
                onClick={handleDemo}
                disabled={demoLoading}
                className="zb-btn-primary w-full py-3 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{demoLoading ? 'Launching Demo…' : 'Try Live Demo (1-Click)'}</span>
              </button>

              <a
                href={GOOGLE_AUTH_URL}
                className="zb-btn-secondary w-full py-3 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z" />
                </svg>
                <span>Continue with Google</span>
              </a>
            </div>

            <div className="relative flex py-2 items-center mb-5">
              <div className="flex-grow border-t border-zb-border"></div>
              <span className="flex-shrink mx-3 text-xs font-medium text-zb-muted-ink">or with email</span>
              <div className="flex-grow border-t border-zb-border"></div>
            </div>

            {info && (
              <div role="status" className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-zb-accent">
                {info}
              </div>
            )}

            {error && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-zb-danger">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zb-ink mb-1.5" htmlFor="login-email">
                  Work Email
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  required
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="you@clinic.com"
                  className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5 placeholder-zb-muted-ink/70"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zb-ink mb-1.5" htmlFor="login-password">
                  Password
                </label>
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5 placeholder-zb-muted-ink/70"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-zb-pine hover:bg-zb-pine-soft text-white font-semibold text-sm transition-colors disabled:opacity-50"
              >
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <p className="mt-6 pt-5 border-t border-zb-border text-center text-xs text-zb-muted-ink">
              New to zendaBot?{' '}
              <Link to="/register" className="text-zb-primary hover:underline font-semibold">
                Create workspace
              </Link>
            </p>
          </div>
        </main>
      </div>
    </>
  );
}
