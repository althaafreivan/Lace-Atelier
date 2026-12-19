import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: 'root' | 'viewport';
  title?: string;
  resetKey?: string | number;
  onSwitchToCanvas?: () => void;
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Borderless defense-in-depth ErrorBoundary for the root shell and isolated
 * Hero Viewports. Prevents blank black screens and offers direct recovery.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error.',
    };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn(
      `[ErrorBoundary:${this.props.title ?? this.props.variant ?? 'root'}]`,
      error,
      info.componentStack,
    );
  }

  public override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private readonly handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onRetry) {
      this.props.onRetry();
    } else if (this.props.variant === 'root' && typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private readonly handleSwitchToCanvas = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onSwitchToCanvas?.();
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isRoot = (this.props.variant ?? 'viewport') === 'root';
    const title = this.props.title ?? (isRoot ? 'Lace Atelier' : 'Viewport');

    return (
      <div
        data-testid="error-boundary-fallback"
        role="alert"
        style={{
          backgroundColor: 'var(--surface-canvas-void)',
          color: 'var(--text-primary)',
          minHeight: isRoot ? '100vh' : '100%',
        }}
        className="flex h-full w-full items-center justify-center p-6 select-none"
      >
        <div
          style={{
            maxWidth: '380px',
            width: '100%',
            borderRadius: '18px',
            backgroundColor: 'var(--surface-solid-2)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
          }}
          className="flex flex-col gap-3 p-5"
        >
          <div className="flex items-start gap-3">
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '10px',
                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                color: 'var(--semantic-danger)',
              }}
              className="flex shrink-0 items-center justify-center"
            >
              <AlertTriangle size={16} strokeWidth={1.75} />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-[13.5px] font-semibold leading-tight">
                {title} paused safely
              </h2>
              <p
                style={{ color: 'var(--text-secondary)' }}
                className="break-words text-[11.5px] leading-snug"
              >
                {this.state.errorMessage}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {this.props.onSwitchToCanvas && (
              <button
                type="button"
                data-testid="error-boundary-switch-canvas"
                onClick={this.handleSwitchToCanvas}
                style={{
                  height: '30px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-control)',
                  boxShadow: 'var(--specular-hairline-subtle)',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press px-3 text-[11.5px] font-medium hover:bg-[var(--bg-control-hover)]"
              >
                Switch to Canvas
              </button>
            )}
            <button
              type="button"
              data-testid="error-boundary-reload"
              onClick={this.handleReload}
              style={{
                height: '30px',
                borderRadius: '10px',
                backgroundColor: 'var(--accent)',
                color: '#FFFFFF',
              }}
              className="ui-control ui-btn-press flex items-center gap-1.5 px-3 text-[11.5px] font-semibold hover:bg-[var(--accent-hover)]"
            >
              <RotateCcw size={12} strokeWidth={1.8} />
              <span>Reload View</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export function ViewportErrorBoundary(props: Omit<ErrorBoundaryProps, 'variant'>) {
  return <ErrorBoundary {...props} variant="viewport" />;
}
