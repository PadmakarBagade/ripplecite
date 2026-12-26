import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { APP_TAGLINE } from '@ripplecite/shared';
import { AppRoutes } from './App';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('App routes', () => {
  it('renders Landing page with tagline and primary CTAs', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: APP_TAGLINE })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create an account/i })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('renders workspace overview and repository tabs', () => {
    renderAt('/app/repos/sample-id/map');
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Repository sections' })).toBeInTheDocument();
    expect(screen.getByText(/Brain Map requires a published snapshot/i)).toBeInTheDocument();
  });

  it('renders 404 state for unknown routes', () => {
    renderAt('/non-existent-route');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
