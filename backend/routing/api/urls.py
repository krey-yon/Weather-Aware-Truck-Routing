from django.urls import path

from .views import analyze_routes_view, geocode_view, health_view, schema_view

urlpatterns = [
    path("health/", health_view, name="health"),
    path("health", health_view, name="health-noslash"),
    path("schema/", schema_view, name="openapi-schema"),
    path("schema", schema_view, name="openapi-schema-noslash"),
    path("locations/", geocode_view, name="locations-search"),
    path("locations", geocode_view, name="locations-search-noslash"),
    path("route-analyses/", analyze_routes_view, name="route-analyses"),
    path("route-analyses", analyze_routes_view, name="route-analyses-noslash"),
    # Backward-compatible aliases (One-Version Rule)
    path("geocode/", geocode_view, name="geocode"),
    path("geocode", geocode_view, name="geocode-noslash"),
    path("routes/analyze/", analyze_routes_view, name="analyze-routes"),
    path("routes/analyze", analyze_routes_view, name="analyze-routes-noslash"),
]
