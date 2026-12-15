import { Component, type ReactNode } from "react";
import { isChunkLoadError, reloadForNewBuild } from "../services/staleChunk";
import { reportClientError } from "../services/errorReporter";

type Props = {
  children: ReactNode;
  /** The page's path: a new path clears the message, so the next page draws. */
  resetKey?: string;
};

type State = { error: unknown; reloading: boolean };

/**
 * A page that fails to draw shows a short message with a Reload button, not a
 * blank tab. Page code missing after a release reloads the tab once by itself
 * (services/staleChunk.ts). Without this, React unmounts the whole app on any
 * error while drawing, and the tab goes blank.
 */
export default class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error };
  }

  componentDidCatch(error: unknown): void {
    if (isChunkLoadError(error) && reloadForNewBuild()) {
      this.setState({ reloading: true });
      return;
    }
    // Caught here, so the page's own error listeners never see it: report it.
    reportClientError(error, "hub");
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null, reloading: false });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.state.reloading) {
      return (
        <p className="page-loading" aria-busy="true">
          Loading…
        </p>
      );
    }
    return (
      <div className="empty-state" role="alert">
        <p>
          <strong>This page didn't load.</strong> Something went wrong while opening it. Reloading usually fixes it.
        </p>
        <button type="button" className="retry-button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
