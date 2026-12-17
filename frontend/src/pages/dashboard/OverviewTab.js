import React, { useState, useEffect } from 'react';
import { ArrowRight, CalendarDays, Cpu, MessageSquareText, Radio } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { whatsappService, schedulingService } from '../../services/api';

export default function OverviewTab({ setActiveTab }) {
  const { user, tenantId } = useAuth();
  const [waStatus, setWaStatus] = useState({ status: 'checking' });
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      if (!tenantId) return;
      try {
        const [wa, appts] = await Promise.allSettled([
          whatsappService.getStatus(tenantId),
          schedulingService.listAppointments(tenantId),
        ]);
        if (isMounted) {
          if (wa.status === 'fulfilled') setWaStatus(wa.value);
          if (appts.status === 'fulfilled') setAppointments(appts.value?.appointments || []);
        }
      } catch (err) {
        console.error('Failed to load overview:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, [tenantId]);

  const isEdgeSimulator = waStatus.status === 'simulator_mode';
  const isWaConnected = waStatus.status === 'connected';
  const scheduledCount = appointments.filter((a) => a.status === 'scheduled').length;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="bg-zb-pine text-white rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-2xl space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            {user?.name || 'Workspace'} Reception Desk
          </h2>
          <p className="text-sm text-emerald-100/80 leading-relaxed">
            Chat with your AI receptionist, review upcoming visits, and manage open time slots from one workspace.
          </p>
        </div>

        <div className="flex flex-wrap gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('simulator')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-zb-primary hover:bg-zb-primary-hover text-white rounded-xl text-sm font-semibold transition-colors"
          >
            <MessageSquareText className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Open Reception Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('appointments')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-zb-pine-soft hover:bg-white/10 text-white rounded-xl text-sm font-medium border border-white/15 transition-colors"
          >
            <span>Schedule &amp; Slots</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zb-surface border border-zb-border rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-medium text-zb-muted-ink">
            <span>Reception Status</span>
            <Radio className="w-4 h-4 text-zb-primary" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3">
            <div className="font-display text-xl font-bold text-zb-pine">
              {isEdgeSimulator || isWaConnected ? 'Online' : 'Standby'}
            </div>
            <p className="text-xs text-zb-muted-ink mt-1">
              {isWaConnected ? 'WhatsApp Business active' : 'Web reception chat active'}
            </p>
          </div>
        </div>

        <div className="bg-zb-surface border border-zb-border rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-medium text-zb-muted-ink">
            <span>Active Bookings</span>
            <CalendarDays className="w-4 h-4 text-zb-primary" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3">
            <div className="font-display text-2xl font-extrabold text-zb-pine tabular-nums">{scheduledCount}</div>
            <p className="text-xs text-zb-muted-ink mt-1 tabular-nums">{appointments.length} total scheduled visits</p>
          </div>
        </div>

        <div className="bg-zb-surface border border-zb-border rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-medium text-zb-muted-ink">
            <span>Calendar Guard</span>
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-zb-muted text-zb-pine">UTC</span>
          </div>
          <div className="mt-3">
            <div className="font-display text-xl font-bold text-zb-pine">Conflict-Free</div>
            <p className="text-xs text-zb-muted-ink mt-1">Automatic overlap protection</p>
          </div>
        </div>

        <div className="bg-zb-surface border border-zb-border rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-medium text-zb-muted-ink">
            <span>AI Receptionist</span>
            <Cpu className="w-4 h-4 text-zb-primary" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3">
            <div className="font-display text-xl font-bold text-zb-pine">24/7 Active</div>
            <p className="text-xs text-zb-muted-ink mt-1">Instant slot checks &amp; booking</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-zb-surface border border-zb-border rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zb-border flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-zb-pine">Recent Appointments</h3>
            <button
              type="button"
              onClick={() => setActiveTab('appointments')}
              className="text-xs font-semibold text-zb-primary hover:underline"
            >
              View all ({appointments.length})
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center text-zb-muted-ink text-sm">Loading appointments...</div>
          ) : appointments.length === 0 ? (
            <div className="py-10 px-6 text-center text-sm text-zb-muted-ink">
              No appointments booked yet. Open Reception Chat to schedule one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-zb-muted-ink bg-zb-bg border-b border-zb-border">
                    <th className="px-5 py-3 font-semibold">Client</th>
                    <th className="px-5 py-3 font-semibold">Phone</th>
                    <th className="px-5 py-3 font-semibold">Start Time (UTC)</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zb-border">
                  {appointments.slice(0, 6).map((appt) => (
                    <tr key={appt.id} className="hover:bg-zb-bg/60">
                      <td className="px-5 py-3.5 font-semibold text-zb-ink">{appt.clientName}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-zb-muted-ink">{appt.clientPhone}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-zb-ink tabular-nums">
                        {appt.startTime.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-block font-mono text-[11px] px-2 py-0.5 rounded font-semibold ${
                            appt.status === 'scheduled'
                              ? 'bg-emerald-50 text-zb-primary border border-emerald-200'
                              : 'bg-red-50 text-zb-danger border border-red-200'
                          }`}
                        >
                          {appt.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-zb-surface border border-zb-border rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-base font-bold text-zb-pine">How Booking Works</h3>
          <ol className="space-y-3.5 text-xs text-zb-muted-ink">
            <li className="flex gap-3 items-start">
              <span className="h-6 w-6 rounded-full bg-zb-muted text-zb-pine font-mono font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <p>Clients ask for open times, book a visit, review appointments, or cancel in plain language.</p>
            </li>
            <li className="flex gap-3 items-start">
              <span className="h-6 w-6 rounded-full bg-zb-muted text-zb-pine font-mono font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <p>Your AI receptionist understands the request and checks live clinic availability.</p>
            </li>
            <li className="flex gap-3 items-start">
              <span className="h-6 w-6 rounded-full bg-zb-muted text-zb-pine font-mono font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <p>Open slots are verified against your schedule before any reservation is confirmed.</p>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
