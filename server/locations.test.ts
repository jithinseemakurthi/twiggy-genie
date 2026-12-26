import assert from "node:assert/strict";
import test from "node:test";
import {
  addressCityMismatch,
  matchingCities,
  nearestCity,
  pinOutsideCity,
} from "../shared/locations.js";

test("locations support state search, city-alias matching, address mismatch detection, and pin distance checks", () => {
  // State, area, and PIN code searches
  assert.deepEqual(matchingCities("Karnataka"), ["Bengaluru"]);
  assert.deepEqual(matchingCities("Maharashtra"), ["Mumbai", "Pune"]);
  assert.deepEqual(matchingCities("Tamil Nadu"), ["Chennai"]);
  assert.deepEqual(matchingCities("Telangana"), ["Hyderabad"]);
  assert.deepEqual(matchingCities("NCR"), ["Delhi"]);
  assert.deepEqual(matchingCities("Koramangala"), ["Bengaluru"]);
  assert.deepEqual(matchingCities("Andheri"), ["Mumbai"]);
  assert.deepEqual(matchingCities("560038"), ["Bengaluru"]);
  assert.deepEqual(matchingCities("400050"), ["Mumbai"]);
  assert.deepEqual(matchingCities("600017"), ["Chennai"]);
  assert.deepEqual(matchingCities("Atlantis"), []);

  // Address mismatch detection (cities, areas, and PIN codes)
  assert.equal(addressCityMismatch("Andheri West, Mumbai", "Bengaluru"), "Mumbai");
  assert.equal(addressCityMismatch("Koramangala 4th Block", "Mumbai"), "Bengaluru");
  assert.equal(addressCityMismatch("560038", "Mumbai"), "Bengaluru");
  assert.equal(addressCityMismatch("Banjara Hills, Hyderabad", "Chennai"), "Hyderabad");
  assert.equal(addressCityMismatch("Indiranagar, Bengaluru", "Bengaluru"), null);
  assert.equal(addressCityMismatch("Delhi Road, Bengaluru", "Bengaluru"), null);
  assert.equal(addressCityMismatch("Test address", "Bengaluru"), null);
  assert.equal(addressCityMismatch("", "Bengaluru"), null);

  // Pin distance checks
  assert.equal(pinOutsideCity("Bengaluru", 12.9716, 77.5946).outside, false);
  assert.equal(pinOutsideCity("Bengaluru", 19.076, 72.8777).outside, true);
  assert.equal(nearestCity(19.076, 72.8777), "Mumbai");
  assert.equal(nearestCity(13.0827, 80.2707), "Chennai");
});
