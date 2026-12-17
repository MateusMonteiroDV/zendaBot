import React, { useState, useEffect, useCallback } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { schedulingService } from '../../services/api';

export default function SettingsTab() {
  const { tenantId, user } = useAuth();
  const [config, setConfig] = useState({
    calendarId: 'primary',
    timeZone: 'America/New_York',
    businessHoursStart: '08:00',
    businessHoursEnd: '18:00',
    appointmentDurationMinutes: 30,
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const loadConfig = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const data = await schedulingService.getConfig(tenantId);
      if (data && Object.keys(data).length > 0) {
        setConfig((prev) => ({ ...prev, ...data }));
      }
    } catch (err) {
      console.warn('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage({ type: '', text: '' });
    try {
      await schedulingService.updateConfig(tenantId, {
        calendarId: config.calendarId,
        timeZone: config.timeZone,
        businessHoursStart: config.businessHoursStart,
        businessHoursEnd: config.businessHoursEnd,
        appointmentDurationMinutes: Number(config.appointmentDurationMinutes),
      });
      setMessage({ type: 'success', text: 'Scheduling settings saved.' });
    } catch (err) {
      setMessage({ type: 'error', text: `Failed to save settings: ${err.response?.data?.message || err.message}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-zb-surface border border-zb-border rounded-2xl p-6">
        <h2 className="font-display text-2xl font-bold text-zb-pine">Workspace &amp; Calendar Settings</h2>
        <p className="text-sm text-zb-muted-ink mt-1">
          Configure business hours, appointment duration, and calendar preferences.
        </p>
      </div>

      {message.text && (
        <div
          role="status"
          className={`p-4 rounded-xl text-xs font-medium flex items-center justify-between border ${
            message.type === 'success'
              ? 'bg-emerald-50 text-zb-primary border-emerald-200'
              : 'bg-red-50 text-zb-danger border-red-200'
          }`}
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage({ type: '', text: '' })} aria-label="Dismiss message" className="p-1">
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-zb-surface border border-zb-border rounded-2xl p-6 space-y-6">
        {loading ? (
          <div className="py-8 text-center text-xs text-zb-muted-ink">Loading settings...</div>
        ) : (
          <>
            <div className="space-y-4 pb-6 border-b border-zb-border">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zb-muted-ink">Business Profile</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-biz" className="block text-zb-ink font-semibold mb-1">Business Name</label>
                  <input
                    id="cfg-biz"
                    type="text"
                    disabled
                    value={user?.name || ''}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-muted-ink cursor-not-allowed"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-email" className="block text-zb-ink font-semibold mb-1">Contact Email</label>
                  <input
                    id="cfg-email"
                    type="text"
                    disabled
                    value={user?.email || ''}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-muted-ink cursor-not-allowed"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 pb-6 border-b border-zb-border">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zb-muted-ink">Calendar Sync</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-cal" className="block text-zb-ink font-semibold mb-1">Calendar ID</label>
                  <input
                    id="cfg-cal"
                    type="text"
                    required
                    value={config.calendarId}
                    onChange={(e) => setConfig({ ...config, calendarId: e.target.value })}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-tz" className="block text-zb-ink font-semibold mb-1">Timezone</label>
                  <select
                    id="cfg-tz"
                    value={config.timeZone}
                    onChange={(e) => setConfig({ ...config, timeZone: e.target.value })}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink"
                  >
                    <option value="America/New_York">America/New_York (EST)</option>
                    <option value="America/Chicago">America/Chicago (CST)</option>
                    <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                    <option value="America/Sao_Paulo">America/Sao_Paulo (BRT)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zb-muted-ink">Business Hours &amp; Slot Duration</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label htmlFor="cfg-start" className="block text-zb-ink font-semibold mb-1">Opening Time</label>
                  <input
                    id="cfg-start"
                    type="time"
                    required
                    value={config.businessHoursStart}
                    onChange={(e) => setConfig({ ...config, businessHoursStart: e.target.value })}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-end" className="block text-zb-ink font-semibold mb-1">Closing Time</label>
                  <input
                    id="cfg-end"
                    type="time"
                    required
                    value={config.businessHoursEnd}
                    onChange={(e) => setConfig({ ...config, businessHoursEnd: e.target.value })}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-dur" className="block text-zb-ink font-semibold mb-1">Slot Duration</label>
                  <select
                    id="cfg-dur"
                    value={config.appointmentDurationMinutes}
                    onChange={(e) => setConfig({ ...config, appointmentDurationMinutes: Number(e.target.value) })}
                    className="w-full bg-zb-bg border border-zb-border rounded-lg p-2.5 text-zb-ink"
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes</option>
                    <option value={60}>60 minutes</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 bg-zb-primary hover:bg-zb-primary-hover text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
