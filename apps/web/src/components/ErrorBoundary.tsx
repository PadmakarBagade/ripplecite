import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './ErrorState';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error reporting hooks wire in during hardening (Phase 10).
  }

  override render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto max-w-2xl px-6 py-16">
          <ErrorState
            title="Unexpected application error"
            message={this.state.message}
            onRetry={() => this.setState({ hasError: false, message: '' })}
          />
        </main>
      );
    }
    return this.props.children;
  }
}
