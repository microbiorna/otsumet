import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { brand } from "./lib/brand";
import "./styles.css";

/** Last resort: say what happened and offer a way back instead of leaving an empty window. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main role="alert" className="grid h-full place-items-center p-8">
        <div className="flex max-w-[56ch] flex-col items-start gap-3">
          <h1 className="text-[15px] font-semibold">Something in the interface broke</h1>
          <p className="text-muted">Your files are unchanged. Reload to go back to the start screen, then open the image again.</p>
          <pre className="num selectable max-w-full overflow-auto rounded-md bg-raised p-3 text-xs">{error.message}</pre>
          <button type="button" className="h-8 rounded-md bg-solid px-3 font-medium text-ink" onClick={() => location.reload()}>Reload</button>
        </div>
      </main>
    );
  }
}

document.title = brand.name;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
