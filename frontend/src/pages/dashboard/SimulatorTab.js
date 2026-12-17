import React, { useState, useRef, useEffect } from 'react';
import { RotateCcw, Send, CheckCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { whatsappService } from '../../services/api';

const BASE_ACTION_LABELS = {
  get_available_slots: 'Checked open slots',
  check_availability: 'Checked open slots',
  check_slots: 'Checked open slots',
  book_appointment: 'Confirmed booking',
  book: 'Confirmed booking',
  list_appointments: 'Checked appointments',
  list: 'Checked appointments',
  cancel_appointment: 'Cancelled booking',
  cancel: 'Cancelled booking',
};

const VALIDATION_LABELS = {
  missing_booking_fields: 'More details needed',
  invalid_booking_date: 'Invalid booking date',
};

const BADGE_TONE_CLASSES = {
  tool: 'bg-zb-muted border-zb-border text-zb-primary',
  neutral: 'bg-zb-bg border-zb-border text-zb-muted-ink',
  warning: 'bg-amber-50 border-amber-200 text-amber-900',
  danger: 'bg-red-50 border-red-200 text-zb-danger',
};

export function getToolBadge(toolUsed) {
  if (typeof toolUsed !== 'string') return null;
  const raw = toolUsed.trim();
  if (!raw) return null;

  if (raw.startsWith('error:') || raw.endsWith('(error)')) {
    return { label: 'Action failed', tone: 'danger' };
  }

  if (raw === 'ai:reply' || raw === 'reply') {
    return { label: 'Direct reply', tone: 'neutral' };
  }
  if (raw === 'fallback:reply') {
    return { label: 'Fallback reply', tone: 'neutral' };
  }

  if (raw.startsWith('validation:')) {
    const key = raw.slice('validation:'.length);
    const label = Object.hasOwn(VALIDATION_LABELS, key) ? VALIDATION_LABELS[key] : null;
    return label ? { label, tone: 'warning' } : null;
  }

  let prefix = '';
  let body = raw;
  if (raw.startsWith('tool:')) {
    prefix = 'tool';
    body = raw.slice('tool:'.length);
  } else if (raw.startsWith('fallback:')) {
    prefix = 'fallback';
    body = raw.slice('fallback:'.length);
  }

  let suffix = '';
  const parenIdx = body.indexOf('(');
  if (parenIdx !== -1) {
    if (!body.endsWith(')')) return null;
    suffix = body.slice(parenIdx + 1, -1);
    body = body.slice(0, parenIdx);
  }

  if (suffix) {
    if (suffix === 'conflict' && (body === 'book_appointment' || body === 'book')) {
      return {
        label: prefix === 'fallback' ? 'Time slot unavailable (fallback)' : 'Time slot unavailable',
        tone: 'warning',
      };
    }
    return null;
  }

  if (!Object.hasOwn(BASE_ACTION_LABELS, body)) {
    return null;
  }

  const baseLabel = BASE_ACTION_LABELS[body];
  if (prefix === 'fallback') {
    return { label: `${baseLabel} (fallback)`, tone: 'neutral' };
  }
  return { label: baseLabel, tone: 'tool' };
}

export default function SimulatorTab() {
  const { tenantId, user } = useAuth();
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'bot',
      text: `Hello! I am the AI scheduling receptionist for ${user?.name || 'your clinic'}. Ask about open times, book an appointment, list scheduled visits, or cancel a reservation.`,
      time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages]);

  const quickPrompts = [
    'What times are available tomorrow?',
    'Book tomorrow at 10:00 AM for Sarah Connor - Dental Checkup',
    'Check my scheduled appointments',
    'Cancel the latest appointment',
  ];

  const handleSendMessage = async (textToSend) => {
    const text = textToSend || inputMessage;
    if (!text.trim() || loading || !tenantId) return;

    const userMsg = {
      id: Date.now(),
      sender: 'user',
      text: text.trim(),
      time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setLoading(true);

    try {
      const response = await whatsappService.sendWebhookMessage(
        tenantId,
        userMsg.text,
        'Web Guest',
        '14155550100'
      );

      const botMsg = {
        id: Date.now() + 1,
        sender: 'bot',
        text: response.reply || 'Message processed.',
        toolUsed: response.toolUsed || null,
        time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const errorMsg = {
        id: Date.now() + 1,
        sender: 'bot',
        text: `Error processing AI message: ${err.response?.data?.message || err.message}`,
        toolUsed: err.response?.data?.toolUsed || null,
        time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        isError: true,
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="bg-zb-surface border border-zb-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-zb-pine">Reception Chat</h2>
          <p className="text-xs text-zb-muted-ink mt-1">
            Preview how clients book with your AI receptionist. Every confirmed booking updates your Schedule tab immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setMessages([
              {
                id: Date.now(),
                sender: 'bot',
                text: 'Conversation reset. Ask about open slots or request a booking.',
                time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
              },
            ])
          }
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zb-ink hover:bg-zb-muted px-3 py-2 rounded-lg border border-zb-border shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Reset Chat</span>
        </button>
      </div>

      <div className="bg-zb-surface border border-zb-border rounded-2xl overflow-hidden flex flex-col h-[580px]">
        <div className="bg-zb-pine text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-zb-primary flex items-center justify-center font-display font-bold text-sm">
              Z
            </div>
            <div>
              <h3 className="text-sm font-semibold">
                {user?.name || 'zendaBot'} · AI Receptionist
              </h3>
              <p className="text-[11px] text-emerald-200 font-mono">
                Online · Replies instantly
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-zb-bg">
          {messages.map((msg) => {
            const isUser = msg.sender === 'user';
            const badge = getToolBadge(msg.toolUsed);
            return (
              <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                    isUser
                      ? 'bg-zb-pine text-white rounded-tr-sm'
                      : msg.isError
                      ? 'bg-red-50 border border-red-200 text-zb-danger rounded-tl-sm'
                      : 'bg-zb-surface border border-zb-border text-zb-ink rounded-tl-sm'
                  }`}
                >
                  {badge && (
                    <div
                      className={`mb-1.5 inline-block px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                        BADGE_TONE_CLASSES[badge.tone] || BADGE_TONE_CLASSES.neutral
                      }`}
                    >
                      {badge.label}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                  <div
                    className={`text-[10px] mt-1.5 flex items-center justify-end gap-1 font-mono ${
                      isUser ? 'text-emerald-200' : 'text-zb-muted-ink'
                    }`}
                  >
                    <span>{msg.time}</span>
                    {isUser && <CheckCheck className="w-3 h-3" aria-hidden="true" />}
                  </div>
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-zb-surface border border-zb-border rounded-2xl rounded-tl-sm px-4 py-3 text-xs text-zb-muted-ink">
                Checking calendar availability...
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="bg-zb-surface px-4 py-2.5 flex flex-wrap gap-2 border-t border-zb-border">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => handleSendMessage(prompt)}
              className="text-[11px] bg-zb-bg hover:bg-zb-muted text-zb-pine px-3 py-1.5 rounded-full border border-zb-border font-medium transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="bg-zb-surface p-3 flex items-center gap-2 border-t border-zb-border"
        >
          <label htmlFor="sim-input" className="sr-only">
            Message to AI scheduling assistant
          </label>
          <input
            id="sim-input"
            type="text"
            placeholder="Message your receptionist as a client..."
            value={inputMessage}
            onChange={(e) => setInputMessage(e.target.value)}
            disabled={loading}
            className="flex-1 bg-zb-bg text-zb-ink text-xs rounded-xl px-4 py-2.5 border border-zb-border placeholder-zb-muted-ink/70"
          />
          <button
            type="submit"
            disabled={loading || !inputMessage.trim()}
            className="inline-flex items-center gap-1.5 bg-zb-primary hover:bg-zb-primary-hover text-white rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-40 transition-colors"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
