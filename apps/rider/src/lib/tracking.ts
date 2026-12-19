import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api, onForcedLogout } from './api';

/**
 * Live location while the rider is online.
 *
 * Android runs this as a foreground service (a sticky "You're online" notification), so updates keep flowing
 * when the screen is off or the rider switches to Google Maps. It needs a development / store build —
 * Expo Go cannot run background location on Android. If background permission is refused we fall back to
 * foreground-only updates.
 */
export const LOCATION_TASK = 'mysoko-rider-location';

let lastSent = 0;
async function send(loc: Location.LocationObject) {
  const now = Date.now();
  if (now - lastSent < 4000) return; // the server also rate-limits; keep well under it
  lastSent = now;
  let battery: number | undefined;
  try { battery = Math.round((await Battery.getBatteryLevelAsync()) * 100); } catch { /* not available */ }
  try {
    await api('/rider/location', {
      body: { lat: loc.coords.latitude, lng: loc.coords.longitude, heading: loc.coords.heading ?? undefined, speed: loc.coords.speed ?? undefined, battery: battery != null && battery >= 0 ? battery : undefined },
    });
  } catch (e: any) {
    // Blocked or logged out by the admin: stop broadcasting location.
    if (e?.status === 401 || e?.status === 403) stopTracking().catch(() => {});
  }
}

// Must be defined at module load (imported from the root layout), before any task can fire.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  await send(data.locations[data.locations.length - 1]);
});

let foregroundSub: Location.LocationSubscription | null = null;
onForcedLogout(() => { stopTracking().catch(() => {}); });

export type TrackingMode = 'background' | 'foreground';

export async function startTracking(intervalSec = 10): Promise<TrackingMode> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error('Location permission is needed to go online');
  if (!(await Location.hasServicesEnabledAsync())) throw new Error('Please turn on GPS / Location');

  // Send one fix immediately so the map updates the moment the rider goes online.
  Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then(send).catch(() => {});

  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ status: 'denied' as const }));
  if (bg.status === 'granted') {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: intervalSec * 1000,
      distanceInterval: 15,
      pausesUpdatesAutomatically: false,
      foregroundService: { notificationTitle: 'You are online 🛵', notificationBody: 'My Soko is sharing your location for deliveries', notificationColor: '#3A86FF', killServiceOnDestroy: false },
    });
    return 'background';
  }
  foregroundSub?.remove();
  foregroundSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: intervalSec * 1000, distanceInterval: 15 }, send);
  return 'foreground';
}

export async function stopTracking() {
  foregroundSub?.remove();
  foregroundSub = null;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}

export async function isTracking() {
  return !!foregroundSub || (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false));
}

/** Opens Google Maps turn-by-turn navigation to a point. */
export function navUrl(lat: number, lng: number) {
  return `google.navigation:q=${lat},${lng}&mode=d`;
}
