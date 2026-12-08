from __future__ import annotations

from datetime import UTC, datetime, timedelta

from rest_framework import serializers


class GeocodeQuerySerializer(serializers.Serializer):
    q = serializers.CharField(max_length=160, required=False, allow_blank=True, default="")
    limit = serializers.IntegerField(min_value=1, max_value=8, required=False)
    page = serializers.IntegerField(min_value=1, max_value=20, required=False, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=8, required=False)

    def validate(self, attrs: dict) -> dict:
        page_size = attrs.get("page_size") or attrs.get("limit") or 5
        attrs["effective_page_size"] = page_size
        attrs["q"] = str(attrs.get("q") or "").strip()
        return attrs


class LocationInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    label = serializers.CharField(max_length=160, required=False, allow_blank=True)
    lng = serializers.FloatField(required=False, min_value=-180.0, max_value=180.0)
    lat = serializers.FloatField(required=False, min_value=-90.0, max_value=90.0)


class AnalyzeRoutesRequestSerializer(serializers.Serializer):
    origin = serializers.JSONField()
    destination = serializers.JSONField()
    departure_time = serializers.CharField(max_length=64)
    load_weight_lbs = serializers.FloatField(min_value=0.0, max_value=200000.0)
    interval_miles = serializers.ChoiceField(choices=[10, 25, 50], default=25)
    mode = serializers.ChoiceField(choices=["demo", "live"], default="live")

    def _validate_location(self, val: object, field_name: str) -> str | dict:
        if isinstance(val, str):
            cleaned = val.strip()
            if not cleaned:
                raise serializers.ValidationError(f"{field_name} cannot be empty.")
            if len(cleaned) > 160:
                raise serializers.ValidationError(
                    f"{field_name} must be 160 characters or fewer."
                )
            return cleaned
        if isinstance(val, dict):
            ser = LocationInputSerializer(data=val)
            ser.is_valid(raise_exception=True)
            data = ser.validated_data
            has_coords = "lng" in data and "lat" in data
            has_name = bool((data.get("name") or data.get("label") or "").strip())
            if not has_coords and not has_name:
                raise serializers.ValidationError(
                    f"{field_name} must include a location name or coordinates."
                )
            return data
        raise serializers.ValidationError(f"{field_name} must be a string or location object.")

    def to_internal_value(self, data: object) -> dict:
        if isinstance(data, dict) and isinstance(data.get("load_weight_lbs"), bool):
            raise serializers.ValidationError(
                {"load_weight_lbs": ["load_weight_lbs must be a number, not a boolean."]}
            )
        return super().to_internal_value(data)

    def validate_origin(self, value: object) -> str | dict:
        return self._validate_location(value, "origin")

    def validate_destination(self, value: object) -> str | dict:
        return self._validate_location(value, "destination")

    def validate_departure_time(self, value: str) -> datetime:
        cleaned = value.strip()
        try:
            dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        except (ValueError, OverflowError) as exc:
            raise serializers.ValidationError(
                "departure_time must be a valid ISO-8601 datetime."
            ) from exc
        if dt.year < 2000 or dt.year > 2100:
            raise serializers.ValidationError(
                "departure_time year must be between 2000 and 2100."
            )
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt.astimezone(UTC)

    def validate(self, attrs: dict) -> dict:
        if attrs.get("mode") == "live":
            dep_dt: datetime = attrs["departure_time"]
            now_utc = datetime.now(UTC)
            earliest = now_utc - timedelta(days=1)
            latest = now_utc + timedelta(days=14)
            if dep_dt < earliest or dep_dt > latest:
                raise serializers.ValidationError(
                    {
                        "departure_time": [
                            "Live weather forecasts are available from 1 day ago through 14 days ahead. "
                            "Choose a nearer departure time or switch to Demo data."
                        ]
                    }
                )
        return attrs
