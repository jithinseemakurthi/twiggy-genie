import React, { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import {
  cityStates,
  matchingCities,
  nearestCityWithDistance,
} from "../shared/locations.js";

export function LocationPicker({
  city,
  onChoose,
}: {
  city: string;
  onChoose: (city: string, coords?: { lat: number; lng: number }) => void;
}) {
  const [query, setQuery] = useState("");
  const [locStatus, setLocStatus] = useState("");
  const [detecting, setDetecting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const matches = matchingCities(query);

  function detectLocation() {
    if (!navigator.geolocation) {
      setLocStatus("GPS is unavailable in this browser. Search or pick a city below.");
      return;
    }
    setDetecting(true);
    setLocStatus("Detecting your current location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDetecting(false);
        const nearest = nearestCityWithDistance(coords.latitude, coords.longitude);
        if (nearest.withinServiceArea) {
          setLocStatus(`Detected ${nearest.city} (~${nearest.distanceKm} km from centre).`);
          onChoose(nearest.city, {
            lat: Number(coords.latitude.toFixed(6)),
            lng: Number(coords.longitude.toFixed(6)),
          });
        } else {
          setLocStatus(
            `You’re ~${nearest.distanceKm} km from the nearest supported city (${nearest.city}). Pick a demo city below to browse.`,
          );
        }
      },
      () => {
        setDetecting(false);
        setLocStatus("Could not access device location. Search by city, area, state, or PIN code.");
      },
      { timeout: 10000 },
    );
  }

  return (
    <div className="cityPicker">
      <div className="cityDetectRow">
        <button
          type="button"
          className="detectCityBtn"
          disabled={detecting}
          onClick={detectLocation}
        >
          <MapPin size={16} />
          {detecting ? "Detecting location…" : "Use my current location"}
        </button>
      </div>
      {locStatus && (
        <p className="locationHint" role="status">
          {locStatus}
        </p>
      )}
      <label>
        Search by city, area, state, or PIN code
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="e.g. Bengaluru, Koramangala, Karnataka, or 560038"
          maxLength={80}
        />
      </label>
      <p role="status">
        {matches.length
          ? "Available delivery cities (pick one to switch or update your address)"
          : "No delivery catalog for that city, area, state, or PIN code. Clear your search to see the 6 supported cities."}
      </p>
      {!matches.length && query.trim() && (
        <button
          type="button"
          className="clearCitySearch"
          onClick={() => {
            setQuery("");
            input.current?.focus();
          }}
        >
          Clear search
        </button>
      )}
      <div className="cityChoices">
        {matches.map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={name === city}
            onClick={() => onChoose(name)}
          >
            <strong>{name}</strong>
            <small>{cityStates[name]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
