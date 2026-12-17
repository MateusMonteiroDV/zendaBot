import Zenda from '../../components/Zenda';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  MessageSquareText,
  CheckCheck,
  ChevronDown,
  Clock3,
  ShieldCheck,
  CalendarX2,
  CalendarDays,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';
import { GOOGLE_AUTH_URL } from '../../services/api';

import { gsap } from 'gsap';
import { useGSAP } from '@gsap/react';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(useGSAP, ScrollTrigger, MotionPathPlugin);

const baseScenarios = {
  check: {
    label: 'Check openings',
    statusLabel: 'Availability checked',
    patientMsg: 'Any openings tomorrow afternoon?',
    patientTime: '14:02',
    botMsg: 'Open slots on Wed 16: 14:00, 15:30, and 17:00. Tap or reply with a time to reserve it.',
    activeTime: null,
    slotState: 'open',
    slotPatient: 'Open slot',
    slotService: '30 min',
    footerNote: 'Showing open Wed 16 afternoon times · 30 min visits',
  },
  book: {
    label: 'Book 14:00',
    statusLabel: 'Appointment confirmed',
    patientMsg: 'Can I book a checkup tomorrow at 14:00? I’m Sarah Lin.',
    patientTime: '14:03',
    botMsg: 'You’re booked, Sarah. See you Wednesday at 14:00 at BrightSmile Dental.',
    activeTime: '14:00',
    slotState: 'confirmed',
    slotPatient: 'Sarah Lin',
    slotService: 'Dental Checkup',
    footerNote: 'Wed 16 · 14:00 locked for Sarah Lin · Confirmation sent',
  },
  reschedule: {
    label: 'Reschedule',
    statusLabel: 'Visit rescheduled',
    patientMsg: 'Could we move my checkup to 15:30 instead?',
    patientTime: '14:04',
    botMsg: 'Moved your visit to Wed 16 at 15:30. The 14:00 slot is open again.',
    activeTime: '15:30',
    slotState: 'confirmed',
    slotPatient: 'Sarah Lin',
    slotService: 'Dental Checkup',
    footerNote: '14:00 released · 15:30 reserved for Sarah Lin',
  },
  cancel: {
    label: 'Cancel visit',
    statusLabel: 'Slot reopened',
    patientMsg: 'Please cancel my 14:00 visit tomorrow.',
    patientTime: '14:05',
    botMsg: 'Cancelled the 14:00 visit for Sarah Lin. That time slot is open again.',
    activeTime: '14:00',
    slotState: 'reopened',
    slotPatient: 'Open slot',
    slotService: 'Available now',
    footerNote: 'Wed 16 · 14:00 returned to open clinic availability',
  },
};

const slotOverrides = {
  '14:00': baseScenarios.book,
  '15:30': {
    statusLabel: 'Appointment confirmed',
    patientMsg: 'Can I reserve Wed 16 at 15:30? I’m Sarah Lin.',
    patientTime: '14:04',
    botMsg: 'Reserved Wed 16 at 15:30 for Sarah Lin. Your confirmation is saved on the clinic calendar.',
    activeTime: '15:30',
    slotState: 'confirmed',
    slotPatient: 'Sarah Lin',
    slotService: 'Dental Checkup',
    footerNote: 'Wed 16 · 15:30 locked for Sarah Lin · Confirmation sent',
  },
  '17:00': {
    statusLabel: 'Appointment confirmed',
    patientMsg: 'Could I take the 17:00 slot on Wed 16? Sarah Lin.',
    patientTime: '14:04',
    botMsg: 'Done, Sarah. You’re scheduled for Wed 16 at 17:00 at BrightSmile Dental.',
    activeTime: '17:00',
    slotState: 'confirmed',
    slotPatient: 'Sarah Lin',
    slotService: 'Dental Checkup',
    footerNote: 'Wed 16 · 17:00 locked for Sarah Lin · Confirmation sent',
  },
};

const painComparisons = [
  {
    icon: Clock3,
    topic: 'After-hours messages',
    withoutCopy:
      'A patient texts at 9:15 PM asking for tomorrow afternoon. By the time your desk opens, they already booked elsewhere.',
    withCopy:
      'zendaBot replies in seconds with real open times and confirms the visit before they leave the chat.',
  },
  {
    icon: ShieldCheck,
    topic: 'Double-booked rooms',
    withoutCopy:
      'Two team members promise the same 10:00 slot across phone and WhatsApp, forcing an awkward reschedule call.',
    withCopy:
      'Every request checks live calendar availability and clinic hours first, offering the next open slot when a time fills.',
  },
  {
    icon: CalendarX2,
    topic: 'Last-minute cancellations',
    withoutCopy:
      'A patient cancels two hours before their appointment and the message sits unread while the chair stays empty.',
    withCopy:
      'Patients cancel in one message and the open time returns to your clinic calendar right away.',
  },
];

const workflowSteps = [
  {
    num: '01',
    label: 'Set hours',
    title: 'Set clinic hours & slot length',
    body: 'Define opening hours, timezone, and 15, 30, 45, or 60-minute visit blocks once in Calendar Settings.',
    chip: 'Mon–Fri · 08:00–18:00 · 30 min',
  },
  {
    num: '02',
    label: 'Find a slot',
    title: 'Answer patients in plain language',
    body: 'Patients ask for openings, reserve a time, or cancel in natural chat—no rigid numbered menus required.',
    chip: 'Natural WhatsApp & web chat',
  },
  {
    num: '03',
    label: 'Book visit',
    title: 'Keep one live clinic schedule',
    body: 'Every AI reservation and manual walk-in sits side by side in Schedule & Slots with instant filtering.',
    chip: 'Zero overlapping visits',
  },
];

const faqs = [
  {
    q: 'How does zendaBot check availability?',
    a: 'Before confirming any visit, zendaBot checks your opening hours, visit duration, and existing bookings for that exact time window. If a slot is already taken, it offers the next open times instead.',
  },
  {
    q: 'What happens when a patient needs to cancel?',
    a: 'Patients can ask to check or cancel their appointment right in chat. Once cancelled, the time slot reopens automatically for the next inquiry.',
  },
  {
    q: 'Can our front desk still book walk-ins manually?',
    a: 'Yes. Inside Schedule & Slots, staff can pick any open time button to create a manual booking or cancel an existing visit with one click.',
  },
  {
    q: 'What is included in the 1-click live demo?',
    a: 'The demo opens the BrightSmile Dental Clinic workspace with pre-loaded appointments and a working Reception Chat so you can test real availability checks and bookings right away.',
  },
];

export default function Home() {
  const { isAuthenticated, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState(false);
  const [activeScenario, setActiveScenario] = useState('book');
  const [selectedSlotTime, setSelectedSlotTime] = useState(null);
  const [openFaq, setOpenFaq] = useState(0);
  const [replay, setReplay] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const step = workflowSteps[stepIndex];
  const home = useRef(null);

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

  const current = selectedSlotTime ? slotOverrides[selectedSlotTime] : baseScenarios[activeScenario];

  // A parked character marks the selected control. Movement stays inside its own lane.
  const rail = useRef(null);
  const answers = useRef(null);

  useLayoutEffect(() => {
    const row = rail.current;
    const marker = row.querySelector('.zenda-marker');
    const target = row.querySelector('[aria-pressed="true"]');
    const center = () => target.offsetLeft + (target.offsetWidth - marker.offsetWidth) / 2;
    const x = Number(gsap.getProperty(marker, 'x'));
    const end = center();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const jump = gsap.timeline({ defaults: { ease: 'power2.out' } });
    if (!marker.dataset.ready || reduced || x === end) {
      gsap.set(marker, { x: end, y: 0 });
    } else {
      jump.addLabel('takeoff')
        .to(marker, {
          duration: 0.46,
          motionPath: { path: [{ x: x + (end - x) * 0.25, y: -15 }, { x: (x + end) / 2, y: 0 }, { x: x + (end - x) * 0.75, y: -10 }, { x: end, y: 0 }], curviness: 1.3 },
          ease: 'power1.inOut',
        }, 'takeoff')
        .to(marker.querySelector('.mascot-arm'), {
          rotation: 30, duration: 0.23, repeat: 1, yoyo: true,
        }, 'takeoff')
        .fromTo(marker.querySelector('.mascot-body'), { scaleY: 0.91 },
          { scaleY: 1, duration: 0.22, ease: 'back.out(2)', immediateRender: false });
    }
    marker.dataset.ready = 'true';
    let previous = end;
    const resize = new ResizeObserver(() => {
      if (center() !== previous) {
        previous = center();
        jump.progress(1);
        gsap.set(marker, { x: previous, y: 0 });
      }
    });
    resize.observe(row);
    resize.observe(target);
    return () => {
      resize.disconnect();
      jump.kill();
      gsap.set(marker.querySelector('.mascot-body'), { scaleY: 1 });
      gsap.set(marker.querySelector('.mascot-arm'), { rotation: 0 });
    };
  }, [stepIndex]);

  useLayoutEffect(() => {
    const list = answers.current;
    const helper = list.querySelector('.zenda-reader');
    const question = list.querySelector('[aria-expanded="true"]');
    if (!question) {
      gsap.set(helper, { autoAlpha: 0 });
      return;
    }
    const position = () => question.getBoundingClientRect().top - list.getBoundingClientRect().top
      + (question.offsetHeight - helper.offsetHeight) / 2;
    const start = Number(gsap.getProperty(helper, 'y'));
    const setY = gsap.quickSetter(helper, 'y', 'px');
    const progress = { value: 0 };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    gsap.set(helper, { autoAlpha: 1 });
    // Read the destination during the accordion transition as the previous answer folds up.
    const follow = gsap.to(progress, {
      value: 1, duration: reduced ? 0 : 0.36, ease: 'power2.out',
      onUpdate: () => setY(start + (position() - start) * progress.value),
    });
    const resize = new ResizeObserver(() => {
      if (progress.value === 1) setY(position());
    });
    resize.observe(list);
    resize.observe(question);
    return () => { follow.kill(); resize.disconnect(); };
  }, [openFaq]);

  // Hero entrance on mount (no ScrollTrigger gate on above-the-fold)
  useGSAP(() => {
    const motion = gsap.matchMedia();
    motion.add('(prefers-reduced-motion: no-preference)', () => {
      const edge = home.current.querySelector('.zenda-peek');
      const grid = edge.nextElementSibling;
      const face = edge.querySelector('svg');
      const glide = gsap.quickTo(face, 'x', { duration: 0.48, ease: 'power3.out' });
      const look = (event) => {
        const rect = edge.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) return;
        const x = gsap.utils.clamp(0, rect.width - face.clientWidth,
          event.clientX - rect.left - face.clientWidth / 2);
        const offset = face.getBoundingClientRect().left - rect.left - Number(gsap.getProperty(face, 'x'));
        glide(x - offset);
      };
      const reset = () => glide(0);
      grid.addEventListener('pointermove', look);
      grid.addEventListener('pointerdown', look);
      window.addEventListener('resize', reset);
      return () => {
        grid.removeEventListener('pointermove', look);
        grid.removeEventListener('pointerdown', look);
        window.removeEventListener('resize', reset);
      };
    });
    motion.add('(prefers-reduced-motion: no-preference) and (pointer: fine)', () => {
      const hero = home.current.querySelector('.zb-hero-wash');
      const agent = hero.querySelector('.zenda-agent');
      const lean = gsap.quickTo(agent, 'rotation', { duration: 0.32, ease: 'power2.out' });
      const gaze = hero.querySelector('.mascot-gaze');
      const moveX = gsap.quickTo(gaze, 'x', { duration: 0.24, ease: 'power2.out' });
      const moveY = gsap.quickTo(gaze, 'y', { duration: 0.24, ease: 'power2.out' });
      const follow = (event) => {
        const box = agent.getBoundingClientRect();
        const dx = event.clientX - box.left - box.width / 2;
        const dy = event.clientY - box.top - box.height / 2;
        moveX(8 * Math.tanh(dx / 100));
        moveY(6 * Math.tanh(dy / 100));
        lean(5 * Math.tanh(dx / 120) * Math.max(0, 1 - Math.hypot(dx, dy) / 480));
      };
      const reset = () => { moveX(0); moveY(0); lean(0); };
      hero.addEventListener('pointermove', follow);
      hero.addEventListener('pointerleave', reset);
      return () => {
        hero.removeEventListener('pointermove', follow);
        hero.removeEventListener('pointerleave', reset);
      };
    });

    return () => motion.revert();
  }, { scope: home });

  useGSAP(
    () => {
      const motion = gsap.matchMedia();
      motion.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from('[data-hero-stagger]', {
          opacity: 0,
          y: 16,
          duration: 0.45,
          stagger: 0.06,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        });
      });
    },
    { scope: home }
  );

  // Studio conversation + calendar sync choreography
  useGSAP(
    () => {
      const motion = gsap.matchMedia();
      motion.add('(prefers-reduced-motion: no-preference)', () => {
        gsap
          .timeline({ defaults: { duration: 0.24, ease: 'power3.out' } })
          .set('.zenda-agent', { attr: { 'data-busy': 'true' } })
          .from('[data-patient]', { opacity: 0, y: 8 })
          .set('.zb-typing', { autoAlpha: 1 })
          .to('.zb-typing i', { y: -4, duration: 0.14, stagger: 0.07, repeat: 2, yoyo: true })
          .set('.zb-typing', { autoAlpha: 0 })
          .from('[data-slot-active="true"]', { scale: 0.97, opacity: 0.55 }, '-=0.05')
          .set('.zenda-agent', { attr: { 'data-busy': 'false' } })
          .from('[data-reply]', { opacity: 0, y: 8 }, '-=0.14');
      });
    },
    { scope: home, dependencies: [activeScenario, selectedSlotTime, replay], revertOnUpdate: true }
  );

  // Bento subtle scroll entrance
  useGSAP(
    () => {
      const motion = gsap.matchMedia();
      motion.add('(prefers-reduced-motion: no-preference)', () => {
        // Enter from behind the feature cards, then settle before the visitor reads.
        const peek = '.zenda-peek';
        gsap.timeline({
          defaults: { ease: 'power2.out' },
          scrollTrigger: { trigger: peek, start: 'top 88%', once: true },
        })
          .from(peek + ' svg', { yPercent: 80, rotation: -20, duration: 0.44 })
          .to(peek + ' .mascot-head', { rotation: 10, duration: 0.26, repeat: 1, yoyo: true }, 0.32)
          .to(peek + ' .mascot-gaze', { x: 9, duration: 0.18, repeat: 1, yoyo: true }, 0.46);
        gsap.from('.zenda-marker svg', {
          scrollTrigger: { trigger: rail.current, start: 'top 92%', once: true },
          x: 48, y: -16, rotation: 10, opacity: 0,
          duration: 0.52, ease: 'power3.out',
        });
        gsap.utils.toArray('[data-bento-card]').forEach((tile) => {
          gsap.from(tile.lastElementChild, {
            scrollTrigger: { trigger: tile, start: 'top 88%', once: true },
            y: 12, opacity: 0.4, duration: 0.38, ease: 'power3.out',
            clearProps: 'transform,opacity',
          });
        });
      });
    },
    { scope: home }
  );

  const wedSlots = [
    { time: '09:00', patient: 'Lucas Vance', service: 'Initial Consult', state: 'locked', interactive: false },
    { time: '11:00', patient: 'Elena Costa', service: 'Hygiene Cleaning', state: 'locked', interactive: false },
    ...['14:00', '15:30', '17:00'].map((slotTime) => {
      const isHighlighted = current.activeTime === slotTime;
      if (isHighlighted) {
        return {
          time: slotTime,
          patient: current.slotPatient,
          service: current.slotService,
          state: current.slotState,
          interactive: true,
        };
      }
      return {
        time: slotTime,
        patient: 'Open slot',
        service: '30 min',
        state: 'open',
        interactive: true,
      };
    }),
  ];

  const nextScenario = selectedSlotTime ? 'reschedule' : ({
    check: 'book', book: 'reschedule', reschedule: 'cancel', cancel: 'check',
  })[activeScenario];

  const handleSlotClick = (slotTime) => {
    setSelectedSlotTime(slotTime);
  };

  return (
    <>
      <Helmet>
        <title>zendaBot: 24/7 Clinic Reception &amp; Conflict-Free Scheduling</title>
        <meta
          name="description"
          content="Fill open clinic slots automatically with 24/7 WhatsApp and web reception. zendaBot checks clinic hours, confirms open times, and prevents overlapping bookings."
        />
      </Helmet>

      <div className="min-h-screen bg-zb-bg text-zb-ink flex flex-col">
        <Navbar />

        <main ref={home} id="main-content" className="flex-1">
          {/* 1. Centered Hero + Wide Interactive Reception & Calendar Studio Stage */}
          <section className="zb-hero-wash pt-12 pb-20 lg:pt-20 lg:pb-24 px-4 sm:px-6 lg:px-8">
            <div className="max-w-4xl mx-auto text-center space-y-6">
              <h1 tabIndex={-1}
                data-hero-stagger
                className="font-display text-4xl sm:text-6xl lg:text-[4.35rem] font-extrabold tracking-[-0.035em] leading-[1.03] text-zb-pine"
              >
                WhatsApp reception that fills your clinic calendar.
              </h1>

              <p
                data-hero-stagger
                className="text-base sm:text-xl text-zb-muted-ink max-w-2xl mx-auto leading-relaxed"
              >
                Patients message anytime. zendaBot checks your clinic hours, offers open slots, and
                confirms appointments automatically without double-booking.
              </p>

              <div data-hero-stagger className="pt-2 flex flex-col items-center gap-3.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto">
                  {isAuthenticated ? (
                    <Link
                      to="/dashboard"
                      className="zb-btn-pine inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm"
                    >
                      <span>Open Live Workspace</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleDemo}
                        disabled={demoLoading}
                        className="zb-btn-pine inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm disabled:opacity-60"
                      >
                        <span>{demoLoading ? 'Launching Workspace…' : 'Try the live clinic demo'}</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                      </button>

                      <a
                        href={GOOGLE_AUTH_URL}
                        className="zb-btn-secondary inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full font-semibold text-sm"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#EA4335"
                            d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"
                          />
                        </svg>
                        <span>Continue with Google</span>
                      </a>
                    </>
                  )}
                </div>

                <p className="text-xs text-zb-muted-ink flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                  <span>BrightSmile Dental sample clinic · No credit card required</span>
                  {!isAuthenticated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <Link
                        to="/login"
                        className="font-semibold text-zb-primary hover:underline underline-offset-4"
                      >
                        Sign in with email
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Wide Interactive Studio Product Stage */}
            <div data-hero-stagger className="max-w-6xl mx-auto mt-6 lg:mt-14 relative">
              <button
                className="zenda-agent"
                type="button"
                data-result={current.slotState}
                aria-label={`Zenda · ${baseScenarios[nextScenario].label}`}
                title={`Zenda · ${baseScenarios[nextScenario].label}`}
                onClick={() => {
                  setSelectedSlotTime(null);
                  setActiveScenario(nextScenario);
                }}
              >
                <Zenda />
              </button>
              <div className="zb-stage-frame overflow-hidden">
                {/* Studio Top Bar */}
                <div className="px-4 sm:px-5 py-3 bg-zb-pine text-white flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold truncate">
                      BrightSmile Dental Clinic · Open 08:00–18:00
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.entries(baseScenarios).map(([key, item]) => {
                      const active = !selectedSlotTime && activeScenario === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedSlotTime(null);
                            setActiveScenario(key);
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-white text-zb-pine'
                              : 'bg-white/10 text-emerald-100 hover:bg-white/20'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setReplay((n) => n + 1)}
                      className="motion-reduce:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium text-emerald-200 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Replay</span>
                    </button>
                  </div>
                </div>

                {/* 2-Pane Split: Left WhatsApp Reception / Right Multi-Day Calendar Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-zb-border">
                  {/* Left 5 cols: WhatsApp Reception Thread */}
                  <div className="zb-messages lg:col-span-5 flex flex-col justify-between min-h-[340px]">
                    <div className="px-4 py-3 bg-white/90 border-b border-zb-border flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-full bg-zb-pine text-white flex items-center justify-center">
                          <MessageSquareText className="w-4 h-4 text-emerald-300" strokeWidth={1.75} aria-hidden="true" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-zb-pine">Zenda · BrightSmile Reception</div>
                          <div className="text-[11px] text-zb-primary font-medium">Online · 24/7</div>
                        </div>
                      </div>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-zb-muted text-zb-muted-ink font-semibold">
                        WhatsApp
                      </span>
                    </div>

                    <div className="p-4 sm:p-5 space-y-3.5 text-sm flex-1">
                      <div data-patient className="flex justify-end">
                        <div className="bg-zb-pine text-white px-3.5 py-2.5 rounded-2xl rounded-tr-sm max-w-[90%] shadow-sm">
                          <p>{current.patientMsg}</p>
                          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-emerald-200 font-mono tabular-nums">
                            <span>{current.patientTime}</span>
                            <CheckCheck className="w-3 h-3" aria-hidden="true" />
                          </div>
                        </div>
                      </div>

                      <div className="relative min-h-[86px]">
                        <span className="zb-typing" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <div data-reply aria-live="polite" className="flex justify-start">
                          <div className="bg-white border border-zb-border text-zb-ink px-3.5 py-2.5 rounded-2xl rounded-tl-sm max-w-[92%] space-y-1.5 shadow-sm">
                            <span className="inline-block font-mono text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-zb-primary border border-emerald-200 font-semibold">
                              {current.statusLabel}
                            </span>
                            <p>{current.botMsg}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-2.5 bg-white/80 border-t border-zb-border text-[11px] text-zb-muted-ink">
                      Select any <strong className="text-zb-pine">Open</strong> slot in Wednesday&apos;s column to preview a booking.
                    </div>
                  </div>

                  {/* Right 7 cols: Multi-Day Clinic Calendar Grid (Cal.com / Amie aesthetic) */}
                  <div className="lg:col-span-7 bg-white p-4 sm:p-6 flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-zb-border">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="w-4 h-4 text-zb-primary" strokeWidth={1.75} aria-hidden="true" />
                        <span className="text-sm font-bold text-zb-pine">Clinic Schedule · Week View</span>
                      </div>
                      <span className="font-mono text-[11px] text-zb-muted-ink tabular-nums">
                        30&nbsp;min visits
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {/* Tue 15 (Calm context column) */}
                      <div className="hidden md:flex flex-col gap-2">
                        <div className="px-2.5 py-1.5 rounded-lg bg-zb-bg border border-zb-border text-center">
                          <div className="text-[11px] font-medium text-zb-muted-ink">Tue</div>
                          <div className="font-mono text-xs font-bold text-zb-pine tabular-nums">15</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-zb-bg border border-zb-border text-xs space-y-0.5">
                          <div className="font-mono text-[11px] font-semibold text-zb-muted-ink tabular-nums">09:00</div>
                          <div className="font-semibold text-zb-ink truncate">Marcus Reed</div>
                          <div className="text-[11px] text-zb-muted-ink truncate">Follow-up</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-zb-bg border border-zb-border text-xs space-y-0.5">
                          <div className="font-mono text-[11px] font-semibold text-zb-muted-ink tabular-nums">11:00</div>
                          <div className="font-semibold text-zb-ink truncate">Clara Novak</div>
                          <div className="text-[11px] text-zb-muted-ink truncate">Whitening</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white border border-dashed border-zb-border text-xs text-zb-muted-ink">
                          <div className="font-mono text-[11px] tabular-nums">14:00</div>
                          <div>Open slot</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-zb-bg border border-zb-border text-xs space-y-0.5">
                          <div className="font-mono text-[11px] font-semibold text-zb-muted-ink tabular-nums">15:30</div>
                          <div className="font-semibold text-zb-ink truncate">Jonas Kim</div>
                          <div className="text-[11px] text-zb-muted-ink truncate">Checkup</div>
                        </div>
                      </div>

                      {/* Wed 16 (Active interactive day) */}
                      <div className="md:col-span-1 flex flex-col gap-2">
                        <div className="px-2.5 py-1.5 rounded-lg bg-zb-pine text-white text-center">
                          <div className="text-[11px] font-medium text-emerald-200">Wed (Tomorrow)</div>
                          <div className="font-mono text-xs font-bold tabular-nums">16</div>
                        </div>

                        {wedSlots.map((row) => {
                          const isSelected = current.activeTime === row.time;
                          const cardClass = `w-full text-left p-2.5 rounded-xl border text-xs transition-colors ${
                            row.state === 'confirmed'
                              ? 'bg-emerald-50 border-emerald-400'
                              : row.state === 'reopened'
                              ? 'bg-amber-50/75 border-amber-300'
                              : row.state === 'locked'
                              ? 'bg-zb-bg border-zb-border'
                              : 'bg-white border-dashed border-zb-border hover:border-zb-primary hover:bg-emerald-50/40'
                          }`;

                          const pill = (
                            <span
                              className={`font-mono text-[9px] px-1.5 py-0.5 rounded-full font-semibold shrink-0 ${
                                row.state === 'confirmed'
                                  ? 'bg-zb-primary text-white'
                                  : row.state === 'reopened'
                                  ? 'bg-amber-100 text-zb-accent border border-amber-300'
                                  : row.state === 'locked'
                                  ? 'bg-zb-muted text-zb-muted-ink'
                                  : 'bg-emerald-50 text-zb-primary border border-emerald-200'
                              }`}
                            >
                              {row.state === 'confirmed'
                                ? 'BOOKED'
                                : row.state === 'reopened'
                                ? 'REOPENED'
                                : row.state === 'locked'
                                ? 'FILLED'
                                : 'OPEN'}
                            </span>
                          );

                          if (!row.interactive) {
                            return (
                              <div key={row.time} className={cardClass}>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-mono text-[11px] font-semibold tabular-nums text-zb-muted-ink">
                                    {row.time}
                                  </span>
                                  {pill}
                                </div>
                                <div className="font-semibold text-zb-ink truncate mt-0.5">{row.patient}</div>
                                <div className="text-[11px] text-zb-muted-ink truncate">{row.service}</div>
                              </div>
                            );
                          }

                          return (
                            <button
                              key={row.time}
                              type="button"
                              data-slot-active={isSelected ? 'true' : undefined}
                              onClick={() => handleSlotClick(row.time)}
                              aria-pressed={isSelected}
                              className={cardClass}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono text-[11px] font-semibold tabular-nums text-zb-pine">
                                  {row.time}
                                </span>
                                {pill}
                              </div>
                              <div className="font-semibold text-zb-ink truncate mt-0.5">{row.patient}</div>
                              <div className="text-[11px] text-zb-muted-ink truncate">{row.service}</div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Thu 17 (Calm context column) */}
                      <div className="hidden md:flex flex-col gap-2">
                        <div className="px-2.5 py-1.5 rounded-lg bg-zb-bg border border-zb-border text-center">
                          <div className="text-[11px] font-medium text-zb-muted-ink">Thu</div>
                          <div className="font-mono text-xs font-bold text-zb-pine tabular-nums">17</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-zb-bg border border-zb-border text-xs space-y-0.5">
                          <div className="font-mono text-[11px] font-semibold text-zb-muted-ink tabular-nums">09:00</div>
                          <div className="font-semibold text-zb-ink truncate">Nora Patel</div>
                          <div className="text-[11px] text-zb-muted-ink truncate">Consultation</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white border border-dashed border-zb-border text-xs text-zb-muted-ink">
                          <div className="font-mono text-[11px] tabular-nums">11:00</div>
                          <div>Open slot</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white border border-dashed border-zb-border text-xs text-zb-muted-ink">
                          <div className="font-mono text-[11px] tabular-nums">14:00</div>
                          <div>Open slot</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-zb-bg border border-zb-border text-xs space-y-0.5">
                          <div className="font-mono text-[11px] font-semibold text-zb-muted-ink tabular-nums">15:30</div>
                          <div className="font-semibold text-zb-ink truncate">David Ortiz</div>
                          <div className="text-[11px] text-zb-muted-ink truncate">Crown Fitting</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quiet Customer-Facing Status Strip */}
                <div className="px-5 py-3 bg-zb-bg border-t border-zb-border flex flex-wrap items-center justify-between gap-2 text-xs text-zb-muted-ink">
                  <span className="font-medium text-zb-pine">{current.footerNote}</span>
                  <span>Live calendar sync · Zero overlapping visits</span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Asymmetric Product Bento Showcase (Cal.com / Intercom Fin pattern) */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24 space-y-10">
            <div className="max-w-2xl space-y-3">
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zb-pine">
                Every booking handled, even after hours
              </h2>
              <p className="text-base text-zb-muted-ink leading-relaxed">
                Built around real clinic scheduling rules so patients book fast and your front desk
                always sees one accurate calendar.
              </p>
            </div>

            <div className="zenda-peek" aria-hidden="true"><Zenda /></div>
            <div data-bento-grid className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Tile 1 (7 cols): After-hours inquiry capture */}
              <div data-bento-card className="zb-bento-card lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-2 max-w-lg">
                  <h3 className="font-display text-xl font-bold text-zb-pine">
                    Captures late-night inquiries automatically
                  </h3>
                  <p className="text-sm text-zb-muted-ink leading-relaxed">
                    When patients write outside office hours, zendaBot checks tomorrow&apos;s open
                    windows and confirms their visit before morning.
                  </p>
                </div>

                <div className="bg-zb-pine text-white rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs text-emerald-200/80 font-mono">
                    <span>Evening queue · Clinic closed</span>
                    <span className="tabular-nums">21:14 – 21:15</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg bg-white/10">
                      <span>“Any checkup slot tomorrow afternoon?”</span>
                      <span className="font-mono text-emerald-200 tabular-nums shrink-0">21:14</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg bg-emerald-500/20 border border-emerald-400/30">
                      <span className="font-medium text-emerald-50">
                        Confirmed Wed 16 · 14:00 for Sarah Lin
                      </span>
                      <span className="font-mono text-emerald-300 tabular-nums shrink-0">21:15</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tile 2 (5 cols): Prevents overlapping schedules */}
              <div data-bento-card className="zb-bento-card lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-2">
                  <h3 className="font-display text-xl font-bold text-zb-pine">
                    Prevents overlapping schedules
                  </h3>
                  <p className="text-sm text-zb-muted-ink leading-relaxed">
                    If two patients request the same hour, the first locks the slot and the second
                    receives the next free times immediately.
                  </p>
                </div>

                <div className="bg-zb-bg border border-zb-border rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-white border border-emerald-300">
                    <span className="font-semibold text-zb-pine">10:00 · Request #1</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-zb-primary text-white font-semibold">
                      BOOKED
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-white border border-zb-border">
                    <span className="text-zb-muted-ink">10:00 · Request #2</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-zb-accent font-semibold">
                      OFFERED 10:30
                    </span>
                  </div>
                </div>
              </div>

              {/* Tile 3 (5 cols): Instant cancellation reopen */}
              <div data-bento-card className="zb-bento-card lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-2">
                  <h3 className="font-display text-xl font-bold text-zb-pine">
                    Reopens cancelled slots instantly
                  </h3>
                  <p className="text-sm text-zb-muted-ink leading-relaxed">
                    Patients cancel in one message and the freed appointment slot becomes bookable
                    again without manual cleanup.
                  </p>
                </div>

                <div className="bg-zb-bg border border-zb-border rounded-xl p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-bold text-zb-pine tabular-nums">14:00</div>
                    <div className="text-zb-muted-ink mt-0.5">Cancelled by patient</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-zb-primary shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-zb-primary border border-emerald-200 font-semibold">
                    OPEN AGAIN
                  </span>
                </div>
              </div>

              {/* Tile 4 (7 cols): Unified front desk + AI schedule */}
              <div data-bento-card className="zb-bento-card lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-2 max-w-lg">
                  <h3 className="font-display text-xl font-bold text-zb-pine">
                    One calendar for front desk and AI
                  </h3>
                  <p className="text-sm text-zb-muted-ink leading-relaxed">
                    Walk-ins added by your receptionists and bookings confirmed in WhatsApp follow
                    the exact same opening hours and slot lengths.
                  </p>
                </div>

                <div className="bg-zb-bg border border-zb-border rounded-xl divide-y divide-zb-border text-xs">
                  <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-zb-pine">09:00 · Lucas Vance</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white border border-zb-border text-zb-muted-ink">
                      Front desk walk-in
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-zb-pine">14:00 · Sarah Lin</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-zb-primary font-semibold">
                      Booked via WhatsApp
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Monumental Deep Pine Workflow Band */}
          <section className="zb-dark-grid text-white py-20 lg:py-24 px-4 sm:px-6 lg:px-8">
            <div className="max-w-7xl mx-auto space-y-12">
              <div className="max-w-2xl space-y-3">
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
                  From first message to confirmed visit
                </h2>
                <p className="text-base text-emerald-100/80 leading-relaxed">
                  Select a step to see how Sarah’s request for a 14:00 checkup becomes a confirmed visit.
                </p>
              </div>

              <div className="zb-booking-example">
                <div className="zb-steps">
                  <div ref={rail} className="zb-step-options" role="group" aria-label="Booking steps">
                    <div aria-hidden="true" className="zenda-marker" data-complete={stepIndex === 2}><Zenda /></div>
                    {workflowSteps.map((item, index) => (
                      <button type="button" key={item.num} aria-pressed={stepIndex === index}
                        onClick={() => setStepIndex(index)}>
                        <span>{item.num}</span>{item.label}
                      </button>
                    ))}
                  </div>
                  <div className="zb-step-detail" aria-live="polite" aria-atomic="true">
                    <div key={step.num}>
                      <h3 className="font-display text-xl font-bold text-white">{step.title}</h3>
                      <p className="text-sm text-emerald-100/80 mt-2">{step.body}</p>
                      <span className="inline-block mt-4 font-mono text-xs text-emerald-200">{step.chip}</span>
                    </div>
                  </div>
                </div>
                <div className="zb-day-sheet" aria-live="polite">
                  <div className="flex items-center justify-between">
                    <strong>Wed 16</strong>
                    <span>BrightSmile Dental</span>
                  </div>
                  <div className="zb-day-slot" data-state={stepIndex}>
                    <time>14:00</time>
                    <span key={step.num}>{['Open slot', 'Requested by Sarah', 'Sarah Lin · Confirmed'][stepIndex]}</span>
                    {stepIndex === 2 && <CheckCircle2 size={18} aria-hidden="true" />}
                  </div>
                  <div className="zb-day-slot"><time>15:30</time>Open slot</div>
                  <div className="zb-day-slot"><time>17:00</time>Open slot</div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Editorial Before / After Comparison Table on Clean White */}
          <section className="bg-white border-b border-zb-border py-20 px-4 sm:px-6 lg:px-8">
            <div className="max-w-7xl mx-auto space-y-10">
              <div className="max-w-2xl space-y-2.5">
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zb-pine">
                  Why clinics switch from manual chat
                </h2>
                <p className="text-base text-zb-muted-ink leading-relaxed">
                  Stop losing patients to unanswered evening messages, double-booked hours, and
                  unread cancellations.
                </p>
              </div>

              <div className="border-y border-zb-border divide-y divide-zb-border">
                <div className="hidden md:grid md:grid-cols-12 gap-6 py-3.5 text-xs font-mono uppercase tracking-wider text-zb-muted-ink">
                  <div className="col-span-3">Clinic bottleneck</div>
                  <div className="col-span-4">Manual WhatsApp &amp; phone</div>
                  <div className="col-span-5">With zendaBot</div>
                </div>

                {painComparisons.map(({ icon: Icon, topic, withoutCopy, withCopy }) => (
                  <div
                    key={topic}
                    className="zb-comparison py-6 grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-6 items-start"
                  >
                    <div className="md:col-span-3 flex items-center gap-2.5">
                      <Icon className="w-5 h-5 text-zb-primary shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <h3 className="font-display text-lg font-bold text-zb-pine">{topic}</h3>
                    </div>

                    <div className="md:col-span-4 space-y-1">
                      <div className="md:hidden text-[11px] font-mono uppercase tracking-wider text-zb-danger">
                        Manual WhatsApp &amp; phone
                      </div>
                      <p className="text-sm text-zb-muted-ink leading-relaxed">{withoutCopy}</p>
                    </div>

                    <div className="md:col-span-5 space-y-1">
                      <div className="md:hidden text-[11px] font-mono uppercase tracking-wider text-zb-primary">
                        With zendaBot
                      </div>
                      <p className="text-sm text-zb-pine leading-relaxed font-medium">{withCopy}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 5. Two-Column Editorial FAQ */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
              <div className="lg:col-span-4 lg:sticky lg:top-24 space-y-3">
                <h2 className="font-display text-3xl font-bold text-zb-pine tracking-tight">
                  Common questions from clinic teams
                </h2>
                <p className="text-sm text-zb-muted-ink leading-relaxed">
                  Everything you need to know before launching the BrightSmile Dental demo workspace.
                </p>
              </div>

              <div ref={answers} className="zenda-answers lg:col-span-8 divide-y divide-zb-border border-y border-zb-border">
                <div className="zenda-reader" aria-hidden="true"><Zenda /></div>
                {faqs.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  const panelId = `zb-faq-panel-${idx}`;
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                        className="w-full py-5 text-left flex items-center justify-between gap-4 hover:text-zb-primary transition-colors"
                      >
                        <span className="font-display text-base sm:text-lg font-bold text-zb-pine">
                          {item.q}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-zb-muted-ink shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </button>
                      <div id={panelId} className="zb-accordion-panel" data-open={isOpen}>
                        <div className="zb-accordion-inner">
                          <p className="pb-5 text-sm text-zb-muted-ink leading-relaxed max-w-2xl">
                            {item.a}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </main>

        {/* 6. Monumental Integrated Dark Closing Band + Footer */}
        <footer className="zb-corner-glow text-white pt-16 pb-10 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 pb-14 border-b border-white/15">
              <div className="space-y-3 max-w-xl">
                <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08]">
                  Open the BrightSmile Dental workspace.
                </h2>
                <p className="text-sm sm:text-base text-emerald-100/80 leading-relaxed">
                  Send a booking message in the live reception chat and watch tomorrow&apos;s clinic
                  schedule update in real time. No credit card required.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleDemo}
                  disabled={demoLoading}
                  className="zb-btn-primary inline-flex items-center gap-2 px-6 py-3.5 rounded-full font-semibold text-sm disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{demoLoading ? 'Launching…' : 'Try the clinic demo'}</span>
                </button>
                <Link
                  to="/pricing"
                  className="px-6 py-3.5 rounded-full border border-white/25 text-white hover:bg-white/10 font-semibold text-sm transition-colors"
                >
                  View Plans
                </Link>
              </div>
            </div>

            <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-emerald-100/75">
              <div className="flex items-center gap-2.5">
                <button type="button" className="zenda-return" aria-label="Back to top" title="Back to top"
                  onClick={() => {
                    home.current?.querySelector('h1')?.focus({ preventScroll: true });
                    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
                  }}>
                  <Zenda />
                  <span aria-hidden="true">↑</span>
                </button>
                <span className="font-display font-bold text-sm text-white">zendaBot</span>
                <span>· 24/7 Clinic Reception &amp; Conflict-Free Scheduling</span>
              </div>
              <div className="flex items-center gap-6">
                <Link to="/pricing" className="hover:text-white transition-colors">Plans</Link>
                <Link to="/about" className="hover:text-white transition-colors">How It Works</Link>
                <Link to="/login" className="hover:text-white transition-colors">Sign In</Link>
                <Link to="/register" className="hover:text-white transition-colors">Register</Link>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
