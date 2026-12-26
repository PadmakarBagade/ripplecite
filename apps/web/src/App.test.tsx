import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { APP_TAGLINE } from '@ripplecite/shared';
import { App } from './App.js';

describe('App scaffold', () => {
  it('renders Ripplecite heading and tagline', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Ripplecite' })).toBeInTheDocument();
    expect(screen.getByText(APP_TAGLINE)).toBeInTheDocument();
  });
});
