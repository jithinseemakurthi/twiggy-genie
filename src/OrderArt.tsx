import React from "react";

export function OrderArt({ stage }: { stage: "cart" | "review" | "menu" }) {
  const ink = "#331b19",
    lime = "#edff42",
    paper = "#fff3d8",
    hot = "#ff702e";
  return (
    <svg
      viewBox="0 0 140 100"
      aria-hidden="true"
      className="orderArt"
      stroke={ink}
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d="M15 35h14M7 48h15M19 61h10M111 18l7-9m1 16 12-5"
        stroke={paper}
      />
      <path
        d="M22 12q1 9 9 10-8 1-9 10-2-9-9-10 7-1 9-10M121 64q1 9 9 10-8 1-9 10-2-9-9-10 7-1 9-10"
        fill={lime}
        stroke="none"
      />
      {stage === "menu" ? (
        <g transform="rotate(-10 70 50)">
          <path d="M42 47q-4-19 12-22 16-14 28 2 22-2 20 20" fill="#ffc552" />
          <path
            d="M52 44q-2-10 7-11m2 11q3-19 15-9m-4 8q10-17 20 0"
            fill="none"
          />
          <path d="M76 40l28-32m-20 32 31-22" stroke={paper} strokeWidth="6" />
          <path d="M76 40l28-32m-20 32 31-22" />
          <path d="M35 48h74q-5 33-37 33T35 48" fill={lime} />
          <rect x="30" y="43" width="83" height="9" rx="4" fill={paper} />
          <path d="M58 81h28v6H58z" fill={hot} />
          <path d="M59 60v4m24-4v4m-18 2q6 10 12 0" fill="none" />
        </g>
      ) : stage === "cart" ? (
        <g transform="rotate(8 70 50)">
          <path d="M62 39V23a15 15 0 0 1 30 0v15" fill="none" />
          <path d="M40 31h60l9 49-15 8H34z" fill={hot} />
          <path d="M40 31h49l5 57H34z" fill={lime} />
          <path
            d="M50 40V26a14 14 0 0 1 28 0v14M52 55v4m23-4v4m-18 5q7 9 14 0"
            fill="none"
          />
          <path d="M39 78h50" strokeDasharray="5 6" strokeWidth="5" />
        </g>
      ) : (
        <g>
          <path d="M9 67h23m-10-9h14" stroke={paper} />
          {[43, 103].map((x) => (
            <g key={x}>
              <circle cx={x} cy="77" r="14" fill={ink} />
              <circle cx={x} cy="77" r="7" fill={paper} />
            </g>
          ))}
          <path
            d="M26 70Q26 49 53 49h12l4 16h10l12-23-6-12h13l6 27q-15 2-18 17H26z"
            fill={hot}
          />
          <rect x="37" y="43" width="33" height="9" rx="4" fill={ink} />
          <path d="M80 29h20l6 9H89M91 53q25-4 29 13h-17L92 39" fill={lime} />
          <path d="M21 17h36v26H21z" fill={lime} />
          <path d="m31 30 6 6 11-13" fill="none" />
          <circle cx="104" cy="31" r="6" fill={paper} />
        </g>
      )}
    </svg>
  );
}
