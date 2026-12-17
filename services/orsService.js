const axios = require("axios");
const turf = require("@turf/turf");

const TIMEOUT_MS = 15000;

/**
 * Road geometry (GeoJSON LineString) through the given [lng, lat] points, in order.
 * Tries openrouteservice first and falls back to the public OSRM server, so a
 * missing key or an outage at one provider does not stop the buses.
 */
async function fetchRouteGeometry(coordinates, { ORS_API_KEY, ORS_BASE_URL }) {
  if (ORS_API_KEY) {
    try {
      const res = await axios.post(
        `${ORS_BASE_URL}/v2/directions/driving-car/geojson`,
        { coordinates },
        { headers: { Authorization: ORS_API_KEY, "Content-Type": "application/json" }, timeout: TIMEOUT_MS }
      );
      const geometry = res.data && res.data.features && res.data.features[0] && res.data.features[0].geometry;
      if (geometry && geometry.type === "LineString") return geometry;
      console.warn("[WARN] openrouteservice returned no route, trying OSRM");
    } catch (err) {
      console.warn(`[WARN] openrouteservice failed (${err.response ? err.response.status : err.message}), trying OSRM`);
    }
  }

  const path = coordinates.map((c) => `${c[0]},${c[1]}`).join(";");
  const res = await axios.get(`https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson`, { timeout: TIMEOUT_MS });
  const geometry = res.data && res.data.routes && res.data.routes[0] && res.data.routes[0].geometry;
  if (!geometry || geometry.type !== "LineString") throw new Error("No routing provider returned a route");
  return geometry;
}

/** Every stop of a route, in travel order, as [lng, lat] pairs. */
function routeWaypoints(routeDoc) {
  const stops = (routeDoc.busStops || []).map((s) => s.coords).filter((c) => Array.isArray(c) && c.length === 2);
  return stops.length >= 2 ? stops : [routeDoc.startPoint.coords, routeDoc.endPoint.coords];
}

// A stop further than this from the line becomes a point the line must pass.
const STOP_REACH_METRES = 120;

/**
 * The road a bus drives along its stops. Routing through every stop makes the line
 * double back wherever a stop sits on a side street or across a divided road, so
 * start with the direct road between the two ends and only pull the line through
 * stops it would otherwise miss. The web app draws its route line with the same rule.
 */
async function fetchBusLine(routeDoc, config) {
  const stops = routeWaypoints(routeDoc);
  let via = [0, stops.length - 1];
  let geometry = await fetchRouteGeometry(via.map((i) => stops[i]), config);
  for (let round = 0; round < 3; round++) {
    const line = turf.lineString(geometry.coordinates);
    const missed = stops
      .map((_, i) => i)
      .filter((i) => !via.includes(i) && turf.pointToLineDistance(turf.point(stops[i]), line, { units: "meters" }) > STOP_REACH_METRES);
    if (missed.length === 0) break;
    via = [...via, ...missed].sort((a, b) => a - b);
    geometry = await fetchRouteGeometry(via.map((i) => stops[i]), config);
  }
  return geometry;
}

module.exports = { fetchRouteGeometry, fetchBusLine };
