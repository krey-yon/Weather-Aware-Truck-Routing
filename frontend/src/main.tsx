import { StrictMode, Suspense, lazy } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { AppErrorBoundary } from "./AppErrorBoundary.tsx";
import "./index.css";
import { startAnalytics } from "./analytics";
import { queryClient } from "./api";

startAnalytics();

const isLocalDevHost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

const DevAgentation =
  import.meta.env.DEV && isLocalDevHost
    ? lazy(() => import("agentation").then((m) => ({ default: m.Agentation })))
    : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </AppErrorBoundary>
    {DevAgentation && (
      <Suspense fallback={null}>
        <DevAgentation />
      </Suspense>
    )}
  </StrictMode>,
);
