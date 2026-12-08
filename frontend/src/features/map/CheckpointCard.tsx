import { useEffect, useRef, type CSSProperties } from "react";
import { CloudRain, Snowflake, Wind, X } from "lucide-react";
import { formatEtMonthDayTime, getRiskColor, type Checkpoint } from "../../domain";

interface CheckpointCardProps {
  checkpoint: Checkpoint;
  routeCode?: string;
  onClose?: () => void;
}

export function CheckpointCard({ checkpoint, routeCode, onClose }: CheckpointCardProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const weather = [
    {
      label: "Wind",
      icon: Wind,
      value: checkpoint.wind_mph === null ? "—" : Math.round(checkpoint.wind_mph),
      units: checkpoint.wind_mph === null ? "Unavailable" : ["mph", checkpoint.wind_dir].filter(Boolean).join(" · "),
    },
    {
      label: "Snow",
      icon: Snowflake,
      value: checkpoint.snow_in_hr === null ? "—" : checkpoint.snow_in_hr.toFixed(2),
      units: checkpoint.snow_in_hr === null ? "Unavailable" : "in/hr",
    },
    {
      label: "Rain",
      icon: CloudRain,
      value: checkpoint.rain_in_hr === null ? "—" : checkpoint.rain_in_hr.toFixed(2),
      units: checkpoint.rain_in_hr === null ? "Unavailable" : "in/hr",
    },
  ];

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, [checkpoint]);

  return (
    <section
      className="checkpoint-card"
      role="dialog"
      aria-label={`Checkpoint details: ${checkpoint.label}`}
      style={{ "--checkpoint-risk": getRiskColor(checkpoint.risk_level) } as CSSProperties}
    >
      <header className="checkpoint-card-header">
        <div className="checkpoint-card-tags">
          {routeCode && <span className="checkpoint-card-route">{routeCode}</span>}
          <span className="checkpoint-card-risk">{checkpoint.risk_label}</span>
          {checkpoint.weather_is_estimate && (
            <span
              className="checkpoint-source"
              title="Forecast borrowed from the nearest sampled weather location"
            >
              Est. forecast
            </span>
          )}
        </div>
        <button
          ref={closeRef}
          type="button"
          aria-label="Close checkpoint inspection"
          className="checkpoint-card-close"
          onClick={onClose}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="checkpoint-card-body">
        <h2>{checkpoint.label}</h2>
        <dl className="checkpoint-card-meta">
          <div>
            <dt>Arrival</dt>
            <dd><time dateTime={checkpoint.eta_utc}>{formatEtMonthDayTime(checkpoint.eta_utc)} ET</time></dd>
          </div>
          <div>
            <dt>Distance from start</dt>
            <dd>{Math.round(checkpoint.distance_miles)} mi</dd>
          </div>
        </dl>
        <dl className="checkpoint-card-weather">
          {weather.map(({ label, icon: Icon, value, units }) => (
            <div key={label}>
              <dt><Icon size={13} aria-hidden="true" />{label}</dt>
              <dd>{value}<small>{units}</small></dd>
            </div>
          ))}
        </dl>
        {checkpoint.reasons.length > 0 && (
          <div className="checkpoint-card-reasons">
            <h3>Risk factors</h3>
            <ul>
              {checkpoint.reasons.map((reason, index) => <li key={index}>{reason.replaceAll(" -> ", " → ")}</li>)}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
