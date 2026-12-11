// Test-only module, not imported into the production bundle.
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import MemberEditor from "../../src/components/MemberEditor";
import "../../src/style.css";
function Fixture() {
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  async function run(fn) { setBusy(true); try { await fn(); } catch(e){ setMessage(e.message); } finally { setBusy(false); } }
  return <main><MemberEditor members={[]} busy={busy} run={run} onDirty={()=>{}} onMessage={setMessage} persist={false}/><p role="status">{message}</p></main>;
}
createRoot(document.getElementById("fixture")).render(<Fixture/>);
