import React, { useState, useEffect, useCallback } from 'react';
import { Clock, Plus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { schedulingService } from '../../services/api';

export function toUtcIsoMinute(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 16);
}

export function parseUtcStartTime(raw) {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!match) return null;
  const [, datePart, timePart, secPart = '00'] = match;
  const [hours, minutes] = timePart.split(':').map(Number);
  const seconds = Number(secPart);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  const isoCandidate = `${datePart}T${timePart}:${secPart}.000Z`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return null;
  if (parsed.toISOString().slice(0, 10) !== datePart) return null;
  return parsed.toISOString();
}

export default function AppointmentsTab() {
  const { tenantId } = useAuth();
  const [selectedDate, setSelectedDate] = useState(() => new Date(Date.now() + 86400_000).toISOString().split('T')[0]);
  const [slots, setSlots] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [loadingAppts, setLoadingAppts] = useState(false);
  const [searchPhone, setSearchPhone] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [formData, setFormData] = useState({
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    serviceName: 'Initial Consultation',
    startTime: '',
    notes: '',
  });

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setModalError('');
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    if (modalOpen) window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, closeModal]);

  const loadSlots = useCallback(async (date) => {
    if (!tenantId) return;
    setLoadingSlots(true);
    try {
      const data = await schedulingService.getSlots(tenantId, date);
      setSlots(data.slots || []);
    } catch (err) {
      console.warn('Failed to fetch slots:', err);
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [tenantId]);

  const loadAppointments = useCallback(async (phone = '') => {
    if (!tenantId) return;
    setLoadingAppts(true);
    try {
      const data = await schedulingService.listAppointments(tenantId, phone);
      setAppointments(data.appointments || []);
    } catch (err) {
      console.warn('Failed to list appointments:', err);
      setAppointments([]);
    } finally {
      setLoadingAppts(false);
    }
  }, [tenantId]);

  useEffect(() => {
    loadSlots(selectedDate);
    loadAppointments();
  }, [selectedDate, loadSlots, loadAppointments]);

  const handleDateChange = (e) => {
    const newDate = e.target.value;
    setSelectedDate(newDate);
    loadSlots(newDate);
  };

  const handleSlotClick = (slot) => {
    const rawDate = typeof slot === 'object' && slot !== null ? slot.startTime : slot;
    const utcMinute = toUtcIsoMinute(rawDate);
    setFormData((prev) => ({ ...prev, startTime: utcMinute }));
    setModalError('');
    setModalOpen(true);
  };

  const handleCancelAppointment = async (appt) => {
    if (!window.confirm(`Cancel appointment for ${appt.clientName}?`)) return;
    try {
      const target = appt.googleEventId || appt.id || appt.clientPhone;
      await schedulingService.cancelAppointment(tenantId, target);
      setFeedback({ type: 'success', text: `Appointment for ${appt.clientName} cancelled.` });
      loadAppointments(searchPhone);
      loadSlots(selectedDate);
    } catch (err) {
      setFeedback({ type: 'error', text: `Failed to cancel: ${err.response?.data?.message || err.message}` });
    }
  };

  const handleBookSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    const startIso = parseUtcStartTime(formData.startTime);
    if (!startIso) {
      setModalError('Please enter a valid UTC date and time.');
      return;
    }

    setSubmitting(true);
    try {
      const endIso = new Date(new Date(startIso).getTime() + 30 * 60000).toISOString();

      await schedulingService.bookAppointment(tenantId, {
        clientName: formData.clientName,
        clientPhone: formData.clientPhone,
        clientEmail: formData.clientEmail,
        serviceName: formData.serviceName,
        startTime: startIso,
        endTime: endIso,
        notes: formData.notes,
      });

      setFeedback({ type: 'success', text: 'Appointment booked successfully.' });
      closeModal();
      setFormData({
        clientName: '',
        clientPhone: '',
        clientEmail: '',
        serviceName: 'Initial Consultation',
        startTime: '',
        notes: '',
      });
      loadAppointments(searchPhone);
      loadSlots(selectedDate);
    } catch (err) {
      setModalError(`Failed to book: ${err.response?.data?.message || err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {feedback.text && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl text-xs font-medium flex items-center justify-between border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-zb-primary border-emerald-200'
              : 'bg-red-50 text-zb-danger border-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback({ type: '', text: '' })} aria-label="Dismiss message" className="p-1">
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zb-surface border border-zb-border rounded-2xl p-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-zb-pine">Schedule &amp; Available Slots</h2>
          <p className="text-sm text-zb-muted-ink mt-1">
            Inspect open time slots in real time or create a manual reservation.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setModalError('');
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-zb-primary hover:bg-zb-primary-hover text-white font-semibold rounded-xl text-sm transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          <span>New Manual Booking</span>
        </button>
      </div>

      <div className="bg-zb-surface border border-zb-border rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zb-border">
          <div>
            <h3 className="font-display text-base font-bold text-zb-pine">Open Time Slots (UTC)</h3>
            <p className="text-xs text-zb-muted-ink">
              Select any open slot below to prefill a manual booking.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="slot-date-picker" className="text-xs text-zb-muted-ink font-semibold">Date:</label>
            <input
              id="slot-date-picker"
              type="date"
              value={selectedDate}
              onChange={handleDateChange}
              className="bg-zb-bg border border-zb-border text-zb-ink text-xs rounded-lg px-3 py-1.5 font-mono"
            />
          </div>
        </div>

        {(() => {
          const availableSlots = slots.filter((s) => (typeof s === 'object' && s !== null ? s.available !== false : true));
          if (loadingSlots) {
            return <div className="py-6 text-center text-xs text-zb-muted-ink">Computing open slots...</div>;
          }
          if (availableSlots.length === 0) {
            return (
              <div className="py-6 text-center text-xs text-zb-muted-ink bg-zb-bg rounded-xl border border-zb-border">
                No open slots found for this date.
              </div>
            );
          }
          return (
            <div className="flex flex-wrap gap-2 pt-1">
              {availableSlots.map((slot, idx) => {
                const rawDate = typeof slot === 'object' && slot !== null ? slot.startTime : slot;
                const timeStr = toUtcIsoMinute(rawDate).slice(11, 16);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSlotClick(slot)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-zb-primary border border-emerald-200 rounded-lg text-xs font-mono font-semibold tabular-nums transition-colors"
                  >
                    <Clock className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{timeStr}</span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>

      <div className="bg-zb-surface border border-zb-border rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zb-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-zb-pine tabular-nums">
            Booked Appointments ({appointments.length})
          </h3>

          <label htmlFor="filter-phone" className="sr-only">Filter by phone</label>
          <input
            id="filter-phone"
            type="text"
            placeholder="Filter by phone..."
            value={searchPhone}
            onChange={(e) => {
              setSearchPhone(e.target.value);
              loadAppointments(e.target.value);
            }}
            className="bg-zb-bg border border-zb-border text-zb-ink text-xs rounded-lg px-3 py-2 placeholder-zb-muted-ink/70"
          />
        </div>

        {loadingAppts ? (
          <div className="py-8 text-center text-xs text-zb-muted-ink">Loading appointments...</div>
        ) : appointments.length === 0 ? (
          <div className="py-10 text-center text-xs text-zb-muted-ink">
            No appointments found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-zb-muted-ink bg-zb-bg border-b border-zb-border">
                  <th className="px-6 py-3 font-semibold">Client</th>
                  <th className="px-6 py-3 font-semibold">Phone</th>
                  <th className="px-6 py-3 font-semibold">Service</th>
                  <th className="px-6 py-3 font-semibold">Date / Time (UTC)</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zb-border">
                {appointments.map((appt) => (
                  <tr key={appt.id} className="hover:bg-zb-bg/60">
                    <td className="px-6 py-3.5 font-semibold text-zb-ink">{appt.clientName}</td>
                    <td className="px-6 py-3.5 text-xs font-mono text-zb-muted-ink">{appt.clientPhone}</td>
                    <td className="px-6 py-3.5 text-xs text-zb-ink">{appt.summary || 'Consultation'}</td>
                    <td className="px-6 py-3.5 text-xs font-mono text-zb-pine tabular-nums">
                      {toUtcIsoMinute(appt.startTime).replace('T', ' ') || '—'}
                    </td>
                    <td className="px-6 py-3.5">
                      <span
                        className={`inline-block font-mono text-[11px] px-2 py-0.5 font-semibold rounded ${
                          appt.status === 'scheduled'
                            ? 'bg-emerald-50 text-zb-primary border border-emerald-200'
                            : 'bg-red-50 text-zb-danger border border-red-200'
                        }`}
                      >
                        {appt.status}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      {appt.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => handleCancelAppointment(appt)}
                          className="px-2.5 py-1 text-xs font-semibold text-zb-danger hover:bg-red-50 rounded-md transition-colors"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-modal-title"
          className="fixed inset-0 z-50 bg-zb-pine/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-zb-surface border border-zb-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-zb-border">
              <h3 id="booking-modal-title" className="font-display text-lg font-bold text-zb-pine">
                New Manual Booking
              </h3>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="p-1 text-zb-muted-ink hover:text-zb-ink rounded-lg"
              >
                <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            {modalError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-zb-danger">
                {modalError}
              </div>
            )}

            <form onSubmit={handleBookSubmit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="manual-name" className="block text-zb-ink font-semibold mb-1">Client Name</label>
                <input
                  id="manual-name"
                  type="text"
                  required
                  placeholder="Sarah Connor"
                  value={formData.clientName}
                  onChange={(e) => setFormData({ ...formData, clientName: e.target.value })}
                  className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink"
                />
              </div>

              <div>
                <label htmlFor="manual-phone" className="block text-zb-ink font-semibold mb-1">WhatsApp Phone</label>
                <input
                  id="manual-phone"
                  type="text"
                  required
                  placeholder="14155550199"
                  value={formData.clientPhone}
                  onChange={(e) => setFormData({ ...formData, clientPhone: e.target.value })}
                  className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink font-mono"
                />
              </div>

              <div>
                <label htmlFor="manual-service" className="block text-zb-ink font-semibold mb-1">Service</label>
                <input
                  id="manual-service"
                  type="text"
                  required
                  value={formData.serviceName}
                  onChange={(e) => setFormData({ ...formData, serviceName: e.target.value })}
                  className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink"
                />
              </div>

              <div>
                <label htmlFor="manual-time" className="block text-zb-ink font-semibold mb-1">Start Date &amp; Time (UTC)</label>
                <input
                  id="manual-time"
                  type="datetime-local"
                  required
                  value={formData.startTime}
                  onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                  className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink font-mono"
                />
                <p className="text-[11px] text-zb-muted-ink mt-1">
                  All times are saved in UTC to match the Cloudflare schedule (not your browser&apos;s local timezone).
                </p>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 bg-zb-muted hover:bg-zb-border text-zb-ink rounded-lg text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-zb-primary hover:bg-zb-primary-hover text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Booking...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
