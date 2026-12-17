import React from 'react';
import { ArrowRight, MessageSquareText, Smartphone } from 'lucide-react';

export default function WhatsAppTab({ setActiveTab }) {
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-zb-surface border border-zb-border rounded-2xl p-6 sm:p-8 space-y-4">
        <span className="inline-block font-mono text-[11px] font-semibold uppercase tracking-wider text-zb-primary bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200">
          Messaging Channels
        </span>
        <h2 className="font-display text-2xl font-bold text-zb-pine">WhatsApp &amp; Web Reception Channels</h2>
        <p className="text-sm text-zb-muted-ink leading-relaxed">
          Your AI receptionist is active in Reception Chat and synced directly with your live calendar.
        </p>

        {setActiveTab && (
          <button
            type="button"
            onClick={() => setActiveTab('simulator')}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-zb-primary hover:bg-zb-primary-hover text-white font-semibold rounded-xl text-sm transition-colors"
          >
            <MessageSquareText className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Open Reception Chat</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-zb-surface border border-zb-border rounded-2xl p-6 space-y-2.5">
          <MessageSquareText className="w-5 h-5 text-zb-primary" strokeWidth={1.75} aria-hidden="true" />
          <h3 className="font-display text-base font-bold text-zb-pine">Web Reception Chat (Active)</h3>
          <p className="text-xs text-zb-muted-ink leading-relaxed">
            Test and share your live AI scheduling experience directly in the browser. Every
            availability check, booking, and cancellation updates your calendar in real time.
          </p>
        </div>

        <div className="bg-zb-surface border border-zb-border rounded-2xl p-6 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Smartphone className="w-5 h-5 text-zb-pine" strokeWidth={1.75} aria-hidden="true" />
            <span className="inline-block font-mono text-[11px] font-semibold uppercase tracking-wider text-zb-muted-ink bg-zb-muted px-2 py-0.5 rounded border border-zb-border">
              Unavailable
            </span>
          </div>
          <h3 className="font-display text-base font-bold text-zb-pine">WhatsApp Business Integration</h3>
          <p className="text-xs text-zb-muted-ink leading-relaxed">
            Direct WhatsApp number connection is not available in this Cloudflare Edge workspace. Use Web Reception Chat to test live AI scheduling and slot updates.
          </p>
        </div>
      </div>
    </div>
  );
}
