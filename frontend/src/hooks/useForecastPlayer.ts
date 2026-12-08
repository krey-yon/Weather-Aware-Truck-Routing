import { useCallback, useEffect, useState } from "react";

export function useForecastPlayer(initialHour = 0, maxHour = 48) {
  const [hourOffset, setHourOffset] = useState<number>(initialHour);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setHourOffset((prev) => (prev >= maxHour ? 0 : prev + 1));
    }, 550);
    return () => window.clearInterval(timer);
  }, [isPlaying, maxHour]);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const selectHour = useCallback((next: number) => {
    setHourOffset(Math.min(maxHour, Math.max(0, next)));
  }, [maxHour]);

  return {
    hourOffset,
    isPlaying,
    setIsPlaying,
    togglePlay,
    selectHour,
  };
}
