import React from "react";

export function GenieMark({ size = 20 }: { size?: number }) {
  return (
    <img
      className="genieMark"
      src="/genie-chat.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
    />
  );
}
