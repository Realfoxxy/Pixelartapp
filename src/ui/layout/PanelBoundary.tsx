import { Component, type ReactNode } from 'react';

/**
 * Keeps a failing panel from taking the app down or leaving a blank/half-drawn panel: it shows
 * a short message instead (with a retry). Never a spinner: a panel shows content or an error.
 */
export class PanelBoundary extends Component<
  { message: string; retry: string; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error('Panel failed', error);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel-error" role="alert">
        <p>{this.props.message}</p>
        <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>
          {this.props.retry}
        </button>
      </div>
    );
  }
}
