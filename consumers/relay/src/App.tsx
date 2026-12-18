import { useState } from "react";
import "../design/components/panel.css";

export function App() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-check="reveal" onClick={() => setOpen(true)}>
        Open the relay
      </button>
      <p className="panel" data-check="result" hidden={!open}>
        Relay is open.
      </p>
    </>
  );
}
