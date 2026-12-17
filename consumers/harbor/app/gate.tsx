"use client";

import { useState } from "react";

export function Gate() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-check="reveal" onClick={() => setOpen(true)}>
        Open the harbor
      </button>
      <p className="gate" data-check="result" hidden={!open}>
        Harbor is open.
      </p>
    </>
  );
}
