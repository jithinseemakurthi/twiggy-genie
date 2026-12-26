export const cityCenters = {
  Bengaluru: [12.972, 77.595],
  Mumbai: [19.076, 72.878],
  Delhi: [28.614, 77.209],
  Hyderabad: [17.385, 78.487],
  Chennai: [13.083, 80.271],
  Pune: [18.52, 73.857],
} as const;

export const cities = Object.keys(cityCenters) as (keyof typeof cityCenters)[];

export const cityStates: Record<string, string> = {
  Bengaluru: "Karnataka",
  Mumbai: "Maharashtra",
  Delhi: "Delhi / NCR",
  Hyderabad: "Telangana",
  Chennai: "Tamil Nadu",
  Pune: "Maharashtra",
};

const cityPincodePrefixes: Record<string, RegExp> = {
  Bengaluru: /\b560\d{3}\b/,
  Mumbai: /\b400\d{3}\b/,
  Delhi: /\b110\d{3}\b/,
  Hyderabad: /\b500\d{3}\b/,
  Chennai: /\b600\d{3}\b/,
  Pune: /\b41[12]\d{3}\b/,
};

const cityAreas: Record<string, string[]> = {
  Bengaluru: [
    "indiranagar",
    "koramangala",
    "whitefield",
    "jayanagar",
    "mg road",
    "hsr",
    "btm",
    "electronic city",
    "marathahalli",
    "yelahanka",
    "rajajinagar",
    "malleshwaram",
  ],
  Mumbai: [
    "andheri",
    "bandra",
    "dadar",
    "powai",
    "colaba",
    "juhu",
    "malad",
    "goregaon",
    "borivali",
    "lower parel",
    "worli",
    "thane",
    "navi mumbai",
  ],
  Delhi: [
    "connaught place",
    "saket",
    "rohini",
    "dwarka",
    "karol bagh",
    "lajpat nagar",
    "hauz khas",
    "vasant kunj",
    "janakpuri",
    "chandni chowk",
  ],
  Hyderabad: [
    "banjara hills",
    "jubilee hills",
    "gachibowli",
    "madhapur",
    "hitech city",
    "kukatpally",
    "secunderabad",
    "begumpet",
    "kondapur",
  ],
  Chennai: [
    "t nagar",
    "adyar",
    "anna nagar",
    "velachery",
    "mylapore",
    "nungambakkam",
    "omr",
    "guindy",
    "tambaram",
    "besant nagar",
  ],
  Pune: [
    "kothrud",
    "hinjewadi",
    "koregaon park",
    "viman nagar",
    "baner",
    "wakad",
    "hadapsar",
    "shivajinagar",
    "aundh",
  ],
};

const aliases: Record<string, string[]> = {
  Bengaluru: ["bangalore", "blr", "karnataka"],
  Mumbai: ["bombay", "maharashtra"],
  Delhi: ["new delhi", "ncr", "delhi"],
  Hyderabad: ["hyd", "telangana"],
  Chennai: ["madras", "tamil nadu", "tamilnadu"],
  Pune: ["poona", "maharashtra"],
};

const cityOnlyAliases: Record<string, string[]> = {
  Bengaluru: ["bengaluru", "bangalore"],
  Mumbai: ["mumbai", "bombay"],
  Delhi: ["delhi", "new delhi"],
  Hyderabad: ["hyderabad"],
  Chennai: ["chennai", "madras"],
  Pune: ["pune", "poona"],
};

export function matchingCities(query: string) {
  const term = query.trim().replace(/\s+/g, " ").toLowerCase();
  if (!term) return [...cities];
  return cities.filter(
    (city) =>
      cityPincodePrefixes[city]?.test(term) ||
      [
        city.toLowerCase(),
        cityStates[city].toLowerCase(),
        ...(aliases[city] ?? []),
        ...(cityAreas[city] ?? []),
      ].some((name) => name.includes(term) || (term.length >= 4 && term.includes(name))),
  );
}

export function distanceKm(
  a: [number, number],
  b: [number, number],
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * sinLng * sinLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function pinOutsideCity(
  city: string,
  lat: number,
  lng: number,
  maxKm = 60,
): { outside: boolean; distance: number } {
  const center = cityCenters[city as keyof typeof cityCenters];
  if (!center) return { outside: false, distance: 0 };
  const d = Math.round(distanceKm([lat, lng], [center[0], center[1]]));
  return { outside: d > maxKm, distance: d };
}

export function nearestCityWithDistance(
  lat: number,
  lng: number,
  maxKm = 60,
): { city: string; distanceKm: number; withinServiceArea: boolean } {
  let best = cities[0] as string;
  let bestDist = Infinity;
  for (const c of cities) {
    const center = cityCenters[c];
    const d = distanceKm([lat, lng], [center[0], center[1]]);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  const rounded = Math.round(bestDist);
  return { city: best, distanceKm: rounded, withinServiceArea: rounded <= maxKm };
}

export function nearestCity(lat: number, lng: number): string {
  return nearestCityWithDistance(lat, lng).city;
}

export function addressCityMismatch(
  address: string,
  selectedCity: string,
): string | null {
  const lower = address.trim().toLowerCase();
  if (!lower) return null;
  // If the selected city or its pincode/area appears in the address, trust it.
  const selectedTokens = [
    ...(cityOnlyAliases[selectedCity] ?? [selectedCity.toLowerCase()]),
    ...(cityAreas[selectedCity] ?? []),
  ];
  if (
    cityPincodePrefixes[selectedCity]?.test(lower) ||
    selectedTokens.some((tok) => new RegExp(`\\b${tok}\\b`).test(lower))
  ) {
    return null;
  }
  for (const city of cities) {
    if (city === selectedCity) continue;
    if (cityPincodePrefixes[city]?.test(lower)) return city;
    const tokens = [
      ...(cityOnlyAliases[city] ?? [city.toLowerCase()]),
      ...(cityAreas[city] ?? []),
    ];
    if (tokens.some((tok) => new RegExp(`\\b${tok}\\b`).test(lower))) {
      return city;
    }
  }
  return null;
}
