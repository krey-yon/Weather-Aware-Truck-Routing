import posthog from "posthog-js";

const REVIEW_SOURCE = "review";

type UmamiTracker = {
  track: (event: string, data?: Record<string, string>) => void;
};

function trackReviewInUmami(path: string): void {
  const started = Date.now();
  const tick = () => {
    const umami = (window as Window & { umami?: UmamiTracker }).umami;
    if (umami) {
      umami.track("review_opened", { path });
      return;
    }
    if (Date.now() - started < 4000) {
      window.setTimeout(tick, 200);
    }
  };
  tick();
}

export function startAnalytics(): void {
  const source = new URLSearchParams(window.location.search).get("src");
  if (source === REVIEW_SOURCE) {
    trackReviewInUmami(window.location.pathname);
  }

  const key = import.meta.env.VITE_POSTHOG_KEY?.trim();
  if (!key) return;

  const host = import.meta.env.VITE_POSTHOG_HOST?.trim() || "https://us.i.posthog.com";

  posthog.init(key, {
    api_host: host,
    autocapture: true,
    capture_pageview: true,
    disable_surveys: true,
    disable_session_recording: true,
    person_profiles: "identified_only",
    loaded(instance) {
      const source = new URLSearchParams(window.location.search).get("src");
      if (!source) return;
      instance.register({ visit_source: source });
      if (source === REVIEW_SOURCE) {
        instance.capture("review_opened", { path: window.location.pathname });
      }
    },
  });
}
