import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';

test('renders zendaBot logo and main heading', async () => {
  render(<App />);
  const headings = await screen.findAllByText(/zendaBot/i);
  expect(headings.length).toBeGreaterThan(0);
});
