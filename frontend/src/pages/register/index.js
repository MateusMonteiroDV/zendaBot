import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BrandMark from '../../components/BrandMark';
import { GOOGLE_AUTH_URL } from '../../services/api';

export default function Register() {
  const { register, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    name: '',
    businessName: '',
    email: '',
    password: '',
    calendarId: 'primary',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      await register({
        name: formData.name,
        businessName: formData.businessName || formData.name,
        email: formData.email,
        password: formData.password,
        calendarId: formData.calendarId || 'primary',
      });
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create account. Please verify your details.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setLoading(true);
    try {
      await demoLogin();
      navigate('/dashboard');
    } catch {
      setError('Failed to launch demo workspace.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>Create Workspace | zendaBot</title>
        <meta name="description" content="Create your zendaBot scheduling workspace" />
      </Helmet>

      <div className="min-h-screen bg-zb-bg text-zb-ink grid grid-cols-1 lg:grid-cols-12">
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
              Launch your AI reception desk in seconds.
            </h1>
            <p className="text-sm text-emerald-100/80 mt-3 leading-relaxed">
              Set your clinic hours, appointment duration, and live schedule in one private workspace —
              ready to answer clients right away.
            </p>
          </div>

          <p className="text-xs text-emerald-100/70 pt-8 border-t border-white/15">
            Want to look around first? Launch the 1-click BrightSmile Dental Clinic demo on the right.
          </p>
        </aside>

        <main className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12">
          <div className="w-full max-w-lg bg-zb-surface border border-zb-border rounded-2xl p-8">
            <h2 className="font-display text-2xl font-bold text-zb-pine">Create zendaBot Workspace</h2>
            <p className="text-sm text-zb-muted-ink mt-1 mb-6">
              Start with Google, launch the 1-click demo, or register with email.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              <button
                type="button"
                onClick={handleDemo}
                disabled={loading}
                className="zb-btn-primary py-2.5 px-4 rounded-xl font-semibold text-xs flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Try Live Demo (1-Click)</span>
              </button>
              <a
                href={GOOGLE_AUTH_URL}
                className="zb-btn-secondary py-2.5 px-4 rounded-xl font-semibold text-xs flex items-center justify-center gap-2"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z" />
                </svg>
                <span>Continue with Google</span>
              </a>
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-zb-danger">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-zb-ink mb-1" htmlFor="reg-name">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    value={formData.name}
                    onChange={handleChange}
                    placeholder="Dr. Maya Lin"
                    className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zb-ink mb-1" htmlFor="reg-biz">
                    Business / Clinic Name
                  </label>
                  <input
                    id="reg-biz"
                    name="businessName"
                    type="text"
                    autoComplete="organization"
                    required
                    value={formData.businessName}
                    onChange={handleChange}
                    placeholder="BrightSmile Clinic"
                    className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zb-ink mb-1" htmlFor="reg-email">
                  Work Email
                </label>
                <input
                  id="reg-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  required
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="you@clinic.com"
                  className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zb-ink mb-1" htmlFor="reg-pass">
                  Password (minimum 6 characters)
                </label>
                <input
                  id="reg-pass"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  className="w-full bg-zb-surface border border-zb-border text-zb-ink text-sm rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zb-ink mb-1" htmlFor="reg-cal">
                  Google Calendar ID
                </label>
                <input
                  id="reg-cal"
                  name="calendarId"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={formData.calendarId}
                  onChange={handleChange}
                  placeholder="primary"
                  className="w-full bg-zb-surface border border-zb-border text-zb-ink font-mono text-xs rounded-xl px-3.5 py-2.5"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-zb-pine hover:bg-zb-pine-soft text-white font-semibold text-sm transition-colors disabled:opacity-50"
              >
                {loading ? 'Creating workspace…' : 'Create Workspace'}
              </button>
            </form>

            <p className="mt-6 pt-5 border-t border-zb-border text-center text-xs text-zb-muted-ink">
              Already have an account?{' '}
              <Link to="/login" className="text-zb-primary hover:underline font-semibold">
                Sign in
              </Link>
            </p>
          </div>
        </main>
      </div>
    </>
  );
}
