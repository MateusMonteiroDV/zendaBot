import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { Check, ArrowRight } from 'lucide-react';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';

export default function Pricing() {
  const { demoLogin } = useAuth();
  const navigate = useNavigate();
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

  const plans = [
    {
      name: 'Solo Practitioner',
      price: '$19',
      period: '/month',
      description: 'For independent doctors, therapists, and consultants managing one calendar.',
      features: [
        'AI Receptionist + Live Calendar Sync',
        'Up to 500 AI bookings per month',
        'Conflict detection & cancellations',
        'Custom business hours & slot length',
      ],
      featured: false,
      buttonText: 'Start Solo Plan',
      link: '/register',
    },
    {
      name: 'Clinic & Team',
      price: '$49',
      period: '/month',
      description: 'For multi-room clinics and service operations needing resilient automation.',
      features: [
        'Dedicated clinic workspace & booking history',
        'Unlimited AI scheduling conversations',
        '24/7 WhatsApp & Web reception assistant',
        'Automatic conflict protection & cancellations',
        'Real-time appointment search & schedule view',
      ],
      featured: true,
      buttonText: 'Launch Clinic Demo',
      isDemo: true,
    },
    {
      name: 'Enterprise Clinics',
      price: 'Custom',
      period: '',
      description: 'For multi-location practices needing custom channels, integrations, and onboarding.',
      features: [
        'Dedicated WhatsApp Business numbers',
        'Google Calendar & EHR integrations',
        'Multi-location team permissions',
        'Priority onboarding & SLA support',
      ],
      featured: false,
      buttonText: 'See How It Works',
      link: '/about',
    },
  ];

  return (
    <>
      <Helmet>
        <title>Plans &amp; Pricing | zendaBot</title>
        <meta name="description" content="Transparent plans for zendaBot AI scheduling" />
      </Helmet>

      <div className="min-h-screen bg-zb-bg text-zb-ink flex flex-col">
        <Navbar />

        <main id="main-content" className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="max-w-2xl mb-12 space-y-3">
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-zb-pine tracking-tight">
              Simple Plans for Clinical &amp; Service Scheduling
            </h1>
            <p className="text-base text-zb-muted-ink">
              Test the entire workflow free via the 1-click live demo before creating a workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {plans.map((plan) => (
              <div
                key={plan.name}
                className={`rounded-2xl p-7 flex flex-col justify-between ${
                  plan.featured
                    ? 'bg-zb-pine text-white zb-workbench'
                    : 'bg-zb-surface text-zb-ink border border-zb-border'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold">{plan.name}</h2>
                    {plan.featured && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zb-primary text-white font-semibold">
                        RECOMMENDED
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-2 min-h-[36px] ${plan.featured ? 'text-emerald-100/80' : 'text-zb-muted-ink'}`}>
                    {plan.description}
                  </p>

                  <div className={`mt-6 flex items-baseline gap-1 pb-5 border-b ${plan.featured ? 'border-white/15' : 'border-zb-border'}`}>
                    <span className="font-display text-4xl font-extrabold tabular-nums">{plan.price}</span>
                    <span className={`text-xs ${plan.featured ? 'text-emerald-100/80' : 'text-zb-muted-ink'}`}>
                      {plan.period}
                    </span>
                  </div>

                  <ul className="mt-6 space-y-3 text-xs">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <Check
                          className={`w-4 h-4 shrink-0 ${plan.featured ? 'text-emerald-300' : 'text-zb-primary'}`}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8">
                  {plan.isDemo ? (
                    <button
                      type="button"
                      onClick={handleDemo}
                      disabled={demoLoading}
                      className="zb-btn-primary w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold disabled:opacity-60"
                    >
                      <span>{demoLoading ? 'Launching Demo…' : plan.buttonText}</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : (
                    <Link
                      to={plan.link}
                      className="zb-btn-secondary w-full block py-3 text-center rounded-xl text-sm font-semibold"
                    >
                      {plan.buttonText}
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </main>
      </div>
    </>
  );
}
