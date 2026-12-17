import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import SimulatorTab, { getToolBadge } from './pages/dashboard/SimulatorTab';
import AppointmentsTab, { parseUtcStartTime, toUtcIsoMinute } from './pages/dashboard/AppointmentsTab';
import WhatsAppTab from './pages/dashboard/WhatsAppTab';
import Login from './pages/login';
import Register from './pages/register';
import api, {
  API_BASE_URL,
  GOOGLE_AUTH_URL,
  authService,
  schedulingService,
  whatsappService,
} from './services/api';

function renderWithProviders(ui, { route = '/' } = {}) {
  return render(
    <HelmetProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </AuthProvider>
    </HelmetProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  jest.restoreAllMocks();
});

describe('1. SimulatorTab toolUsed badges', () => {
  test('maps all Worker toolUsed statuses honestly and never returns Schedule updated', () => {
    expect(getToolBadge('tool:get_available_slots')).toEqual({ label: 'Checked open slots', tone: 'tool' });
    expect(getToolBadge('tool:book_appointment')).toEqual({ label: 'Confirmed booking', tone: 'tool' });
    expect(getToolBadge('tool:list_appointments')).toEqual({ label: 'Checked appointments', tone: 'tool' });
    expect(getToolBadge('tool:cancel_appointment')).toEqual({ label: 'Cancelled booking', tone: 'tool' });

    expect(getToolBadge('fallback:get_available_slots')).toEqual({
      label: 'Checked open slots (fallback)',
      tone: 'neutral',
    });
    expect(getToolBadge('fallback:book_appointment')).toEqual({
      label: 'Confirmed booking (fallback)',
      tone: 'neutral',
    });
    expect(getToolBadge('fallback:list_appointments')).toEqual({
      label: 'Checked appointments (fallback)',
      tone: 'neutral',
    });
    expect(getToolBadge('fallback:cancel_appointment')).toEqual({
      label: 'Cancelled booking (fallback)',
      tone: 'neutral',
    });

    expect(getToolBadge('tool:book_appointment(conflict)')).toEqual({
      label: 'Time slot unavailable',
      tone: 'warning',
    });
    expect(getToolBadge('fallback:book_appointment(conflict)')).toEqual({
      label: 'Time slot unavailable (fallback)',
      tone: 'warning',
    });
    expect(getToolBadge('validation:missing_booking_fields')).toEqual({
      label: 'More details needed',
      tone: 'warning',
    });
    expect(getToolBadge('validation:invalid_booking_date')).toEqual({
      label: 'Invalid booking date',
      tone: 'warning',
    });

    expect(getToolBadge('ai:reply')).toEqual({ label: 'Direct reply', tone: 'neutral' });
    expect(getToolBadge('reply')).toEqual({ label: 'Direct reply', tone: 'neutral' });
    expect(getToolBadge('fallback:reply')).toEqual({ label: 'Fallback reply', tone: 'neutral' });

    expect(getToolBadge('error:chat_history')).toEqual({ label: 'Action failed', tone: 'danger' });
    expect(getToolBadge('tool:book_appointment(error)')).toEqual({ label: 'Action failed', tone: 'danger' });
    expect(getToolBadge('fallback:get_available_slots(error)')).toEqual({ label: 'Action failed', tone: 'danger' });

    expect(getToolBadge('tool:book_appointment(unknown_suffix)')).toBeNull();
    expect(getToolBadge('unmapped_custom_tool')).toBeNull();
    expect(getToolBadge('')).toBeNull();
  });

  test('renders honest badges in SimulatorTab and never shows Schedule updated', async () => {
    localStorage.setItem('zendabot_token', 'jwt-token');
    localStorage.setItem('zendabot_user', JSON.stringify({ id: 'tenant-1', name: 'BrightSmile' }));

    const sendSpy = jest
      .spyOn(whatsappService, 'sendWebhookMessage')
      .mockResolvedValueOnce({ reply: 'Hello there!', toolUsed: 'ai:reply' })
      .mockResolvedValueOnce({ reply: 'Need date and time.', toolUsed: 'validation:missing_booking_fields' })
      .mockResolvedValueOnce({ reply: 'Custom state', toolUsed: 'unknown:state' });

    renderWithProviders(<SimulatorTab />);

    const input = screen.getByLabelText(/message to ai scheduling assistant/i);

    fireEvent.change(input, { target: { value: 'Hi' } });
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText('Direct reply')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Book' } });
    fireEvent.submit(input.closest('form'));
    const warningBadge = await screen.findByText('More details needed');
    expect(warningBadge).toHaveClass('text-amber-900', 'bg-amber-50');

    fireEvent.change(input, { target: { value: 'Unknown' } });
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText('Custom state')).toBeInTheDocument();

    expect(sendSpy).toHaveBeenCalledTimes(3);
    expect(screen.queryByText('Schedule updated')).not.toBeInTheDocument();
  });
});

describe('2. AuthContext.loginWithToken and Login hash validation', () => {
  function AuthHarness({ onResult }) {
    const { isAuthenticated, token, user, loginWithToken } = useAuth();
    return (
      <div>
        <span data-testid="auth-state">{isAuthenticated ? 'yes' : 'no'}</span>
        <span data-testid="auth-token">{token || ''}</span>
        <span data-testid="auth-user">{user?.id || ''}</span>
        <button
          type="button"
          onClick={() =>
            loginWithToken('oauth-jwt-123')
              .then(() => onResult?.('ok'))
              .catch((err) => onResult?.(`err:${err.message}`))
          }
        >
          run-oauth
        </button>
      </div>
    );
  }

  test('loginWithToken clears storage and stays unauthenticated when /auth/me fails or lacks user.id', async () => {
    const results = [];
    const meSpy = jest
      .spyOn(authService, 'me')
      .mockRejectedValueOnce(new Error('Unauthorized'))
      .mockResolvedValueOnce({ user: {} });

    render(
      <AuthProvider>
        <AuthHarness onResult={(r) => results.push(r)} />
      </AuthProvider>
    );

    const btn = await screen.findByRole('button', { name: 'run-oauth' });

    fireEvent.click(btn);
    await waitFor(() => expect(results).toHaveLength(1));
    expect(results[0]).toBe('err:Unauthorized');
    expect(localStorage.getItem('zendabot_token')).toBeNull();
    expect(localStorage.getItem('zendabot_user')).toBeNull();
    expect(screen.getByTestId('auth-state')).toHaveTextContent('no');

    fireEvent.click(btn);
    await waitFor(() => expect(results).toHaveLength(2));
    expect(results[1]).toBe('err:Invalid user profile.');
    expect(localStorage.getItem('zendabot_token')).toBeNull();
    expect(screen.getByTestId('auth-state')).toHaveTextContent('no');
    expect(meSpy).toHaveBeenCalledWith('oauth-jwt-123');
  });

  test('loginWithToken passes override token and persists session only after user.id is returned', async () => {
    const results = [];
    jest.spyOn(api, 'get').mockResolvedValueOnce({ data: { user: { id: 'tenant-9', name: 'Clinic' } } });

    render(
      <AuthProvider>
        <AuthHarness onResult={(r) => results.push(r)} />
      </AuthProvider>
    );

    const btn = await screen.findByRole('button', { name: 'run-oauth' });
    fireEvent.click(btn);

    await waitFor(() => expect(results).toEqual(['ok']));
    expect(api.get).toHaveBeenCalledWith('/auth/me', {
      headers: { Authorization: 'Bearer oauth-jwt-123' },
    });
    expect(localStorage.getItem('zendabot_token')).toBe('oauth-jwt-123');
    expect(screen.getByTestId('auth-state')).toHaveTextContent('yes');
    expect(screen.getByTestId('auth-user')).toHaveTextContent('tenant-9');
  });

  test('Login handles malformed and empty #oauth_token hash without throwing and clears URL hash', async () => {
    window.history.replaceState(null, '', '/login#oauth_token=%E0%A4%A');
    const meSpy = jest.spyOn(authService, 'me');

    const { unmount } = renderWithProviders(<Login />, { route: '/login' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid Google sign-in token.');
    expect(window.location.hash).toBe('');
    expect(meSpy).not.toHaveBeenCalled();
    unmount();

    window.history.replaceState(null, '', '/login#oauth_token=');
    renderWithProviders(<Login />, { route: '/login' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid Google sign-in token.');
    expect(window.location.hash).toBe('');
    expect(meSpy).not.toHaveBeenCalled();
  });
});

describe('3. API_BASE_URL, GOOGLE_AUTH_URL, and OAuth hrefs', () => {
  test('normalizes trailing slash and uses default /api when REACT_APP_API_URL is unset', () => {
    expect(API_BASE_URL).toBe('/api');
    expect(GOOGLE_AUTH_URL).toBe('/api/auth/google');

    const prev = process.env.REACT_APP_API_URL;
    process.env.REACT_APP_API_URL = 'https://edge.zendabot.test/api/';
    try {
      jest.isolateModules(() => {
        const mod = require('./services/api');
        expect(mod.API_BASE_URL).toBe('https://edge.zendabot.test/api');
        expect(mod.GOOGLE_AUTH_URL).toBe('https://edge.zendabot.test/api/auth/google');
      });
    } finally {
      if (prev === undefined) {
        delete process.env.REACT_APP_API_URL;
      } else {
        process.env.REACT_APP_API_URL = prev;
      }
    }
  });

  test('Login and Register Google OAuth links point to GOOGLE_AUTH_URL', () => {
    const { unmount } = renderWithProviders(<Login />, { route: '/login' });
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute('href', GOOGLE_AUTH_URL);
    unmount();

    renderWithProviders(<Register />, { route: '/register' });
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute('href', GOOGLE_AUTH_URL);
  });
});

describe('4. AppointmentsTab UTC helpers and modal error handling', () => {
  test('toUtcIsoMinute and parseUtcStartTime normalize UTC and reject rollover', () => {
    expect(toUtcIsoMinute('2026-12-20T14:30:00.000Z')).toBe('2026-12-20T14:30');
    expect(toUtcIsoMinute('invalid')).toBe('');

    expect(parseUtcStartTime('2026-12-20T10:00')).toBe('2026-12-20T10:00:00.000Z');
    expect(parseUtcStartTime('2026-12-20T10:00:30')).toBe('2026-12-20T10:00:30.000Z');
    expect(parseUtcStartTime('2026-02-30T10:00')).toBeNull();
    expect(parseUtcStartTime('2026-12-20T25:00')).toBeNull();
  });

  test('shows 409 error inside modal with role="alert" and clears it when closed and reopened', async () => {
    localStorage.setItem('zendabot_token', 'jwt-token');
    localStorage.setItem('zendabot_user', JSON.stringify({ id: 'tenant-1', name: 'BrightSmile' }));

    jest.spyOn(schedulingService, 'getSlots').mockResolvedValue({ slots: [] });
    jest.spyOn(schedulingService, 'listAppointments').mockResolvedValue({ appointments: [] });
    jest.spyOn(schedulingService, 'bookAppointment').mockRejectedValue({
      response: { status: 409, data: { message: 'Selected time slot is already booked.' } },
      message: 'Conflict',
    });

    renderWithProviders(<AppointmentsTab />);

    fireEvent.click(screen.getByRole('button', { name: /new manual booking/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/all times are saved in utc/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/client name/i), { target: { value: 'Sarah Connor' } });
    fireEvent.change(within(dialog).getByLabelText(/whatsapp phone/i), { target: { value: '14155550199' } });
    fireEvent.change(within(dialog).getByLabelText(/start date/i), { target: { value: '2026-12-20T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Selected time slot is already booked.');

    fireEvent.click(within(dialog).getByRole('button', { name: /close modal/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /new manual booking/i }));
    const reopenedDialog = await screen.findByRole('dialog');
    expect(within(reopenedDialog).queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('5. WhatsAppTab Cloudflare-only state', () => {
  test('shows Unavailable badge, factual Cloudflare Edge text, zero API calls, and opens simulator', () => {
    const setActiveTab = jest.fn();
    const getStatusSpy = jest.spyOn(whatsappService, 'getStatus');
    const startSpy = jest.spyOn(whatsappService, 'startSession');

    render(<WhatsAppTab setActiveTab={setActiveTab} />);

    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/not available in this cloudflare edge workspace/i)).toBeInTheDocument();
    expect(getStatusSpy).not.toHaveBeenCalled();
    expect(startSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /open reception chat/i }));
    expect(setActiveTab).toHaveBeenCalledWith('simulator');
  });
});
