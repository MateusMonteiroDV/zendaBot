import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { Layers, Cpu, CalendarClock, ShieldAlert, ArrowRight } from 'lucide-react';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';

export default function About() {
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

  const pillars = [
    {
      icon: Layers,
      title: 'Instant Availability Lookups',
      desc: 'Clients ask when you are open in plain language and immediately receive accurate time slots matching your business hours.',
    },
    {
      icon: Cpu,
      title: 'One-Message Bookings',
      desc: 'Patients pick a time and service right inside the chat. zendaBot captures their details and locks the slot automatically.',
    },
    {
      icon: CalendarClock,
      title: 'Conflict-Free Calendar Rules',
      desc: 'Every request is checked against your opening hours, visit length, and existing reservations so double-bookings never happen.',
    },
    {
      icon: ShieldAlert,
      title: 'Self-Service Changes & Cancellations',
      desc: 'Clients can review upcoming visits or cancel anytime, freeing the slot immediately for the next person on your waitlist.',
    },
  ];

  return (
    <>
      <Helmet>
        <title>How It Works | zendaBot</title>
        <meta
          name="description"
          content="Learn how zendaBot automates appointment booking, slot checks, and cancellations for clinics and service teams."
        />
      </Helmet>

      <div className="min-h-screen bg-zb-bg text-zb-ink flex flex-col">
        <Navbar />

        <main id="main-content" className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-12">
          <div className="max-w-3xl space-y-4">
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-zb-pine tracking-tight">
              A front desk that answers every client message in seconds.
            </h1>
            <p className="text-base text-zb-muted-ink leading-relaxed">
              zendaBot connects your clinic hours, appointment durations, and live calendar so
              patients and clients can book or reschedule effortlessly.
            </p>
          </div>

          <div className="border-y border-zb-border grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-zb-border bg-zb-surface rounded-2xl overflow-hidden border">
            {pillars.map(({ icon: Icon, title, desc }, idx) => (
              <div
                key={title}
                className={`p-7 space-y-3 ${idx >= 2 ? 'md:border-t md:border-zb-border' : ''}`}
              >
                <div className="h-10 w-10 rounded-lg bg-zb-muted text-zb-primary flex items-center justify-center">
                  <Icon className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <h2 className="font-display text-lg font-bold text-zb-pine">{title}</h2>
                <p className="text-sm text-zb-muted-ink leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>

          <div className="bg-zb-pine text-white rounded-2xl p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-display text-xl font-bold">Experience the Interactive Reception Desk</h2>
              <p className="text-sm text-emerald-100/80 leading-relaxed">
                Explore the BrightSmile Dental Clinic sample workspace with one click — send a booking
                request in the live chat and watch your schedule update in real time.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDemo}
              disabled={demoLoading}
              className="zb-btn-primary inline-flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm shrink-0 disabled:opacity-60"
            >
              <span>{demoLoading ? 'Launching Demo…' : 'Launch Live Demo'}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </main>
      </div>
    </>
  );
}
