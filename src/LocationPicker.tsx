import React, { useEffect, useRef, useState } from "react";
import { matchingCities } from "../shared/locations.js";

export function LocationPicker({
  city,
  onChoose,
}: {
  city: string;
  onChoose: (city: string) => void;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const matches = matchingCities(query);
  return (
    <div className="cityPicker">
      <label>
        Search by city
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="e.g. Bengaluru or Bangalore"
          maxLength={80}
        />
      </label>
      <p role="status">
        {matches.length
          ? "Cities in the demo catalog"
          : "This demo has no catalog for that location. Clear your search to see available cities."}
      </p>
      <div className="cityChoices">
        {matches.map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={name === city}
            onClick={() => onChoose(name)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
