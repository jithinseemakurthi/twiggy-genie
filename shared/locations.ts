export const cityCenters = {
  Bengaluru: [12.972, 77.595],
  Mumbai: [19.076, 72.878],
  Delhi: [28.614, 77.209],
  Hyderabad: [17.385, 78.487],
  Chennai: [13.083, 80.271],
  Pune: [18.52, 73.857],
};

export const cities = Object.keys(cityCenters);

const aliases: Record<string, string> = {
  Bengaluru: "Bangalore",
  Mumbai: "Bombay",
  Delhi: "New Delhi",
  Chennai: "Madras",
  Pune: "Poona",
};

export function matchingCities(query: string) {
  const term = query.trim().replace(/\s+/g, " ").toLowerCase();
  return cities.filter((city) =>
    [city, aliases[city] ?? ""].some((name) => name.toLowerCase().includes(term)),
  );
}
