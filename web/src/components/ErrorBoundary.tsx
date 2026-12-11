import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[AstroPerp] Uncaught UI error:", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "radial-gradient(circle at 50% 18%, rgba(8, 71, 247, 0.22), #06070b 58%)",
          color: "#f4f6fb",
          fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 460,
            padding: "28px 24px",
            borderRadius: 14,
            background: "rgba(12, 14, 20, 0.94)",
            border: "1px solid rgba(59, 130, 246, 0.34)",
            boxShadow: "0 20px 60px rgba(0, 0, 0, 0.55)",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: "#3b82f6",
                boxShadow: "0 0 12px rgba(59, 130, 246, 0.85)",
              }}
            />
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#60a5fa",
                fontFamily: '"JetBrains Mono", monospace',
              }}
            >
              AstroPerp Recovery
            </span>
          </div>

          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>
            Something interrupted the terminal
          </h1>

          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "#94a3b8" }}>
            Your funds and open positions remain safely on-chain. Reload the interface to restore live oracle and RPC
            state.
          </p>

          {this.state.message && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 8,
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                color: "#cbd5e1",
                fontSize: 11.5,
                lineHeight: 1.45,
                wordBreak: "break-word",
                fontFamily: '"JetBrains Mono", monospace',
              }}
            >
              {this.state.message}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 4 }}>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                height: 38,
                padding: "0 18px",
                borderRadius: 8,
                border: "1px solid rgba(96, 165, 250, 0.45)",
                background: "linear-gradient(180deg, #1d63ff 0%, #0847f7 100%)",
                color: "#ffffff",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload Interface
            </button>
          </div>
        </div>
      </div>
    );
  }
}
