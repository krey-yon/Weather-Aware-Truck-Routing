import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface MapErrorBoundaryProps {
  children: ReactNode;
}

interface MapErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class MapErrorBoundary extends Component<
  MapErrorBoundaryProps,
  MapErrorBoundaryState
> {
  state: MapErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
  };

  static getDerivedStateFromError(error: Error): MapErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || "Unable to render interactive map.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Map panel error caught by MapErrorBoundary:", error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex h-[500px] w-full flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-6 text-center shadow-xs lg:h-[680px]"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-base font-bold text-slate-900">
            Map renderer unavailable
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-600">
            {this.state.errorMessage}. Route comparison, risk scores, and checkpoint
            details remain fully interactive on the right.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D5FD1] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#174EB0] focus:outline-none"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry map
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
