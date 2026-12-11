import React, { useState } from "react";
import { photoUrl } from "../services/photos";
export default function MemberPortrait({ member, preview }) {
  const url = preview || photoUrl(member.photo);
  const [failed, setFailed] = useState("");
  const initials = (member.name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((n) => n[0].toUpperCase()).join("");
  return url && failed !== url ? <img src={url} alt="" onError={() => setFailed(url)} /> : <span className="portrait-initials" aria-hidden="true">{initials || "?"}</span>;
}
