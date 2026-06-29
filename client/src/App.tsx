import { useState } from "react";
import type { SessionDescriptor } from "./types";
import { Landing } from "./components/Landing";
import { StudentJoin } from "./components/StudentJoin";
import { ProfessorCreate } from "./components/ProfessorCreate";
import { StudentDashboard } from "./components/StudentDashboard";
import { ProfessorConsole } from "./components/ProfessorConsole";

const STORAGE_KEY = "mockstock.session";

function loadDescriptor(): SessionDescriptor | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionDescriptor) : null;
  } catch {
    return null;
  }
}

function saveDescriptor(desc: SessionDescriptor | null): void {
  try {
    if (desc) localStorage.setItem(STORAGE_KEY, JSON.stringify(desc));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

type Nav = "landing" | "studentJoin" | "professorCreate";

export function App() {
  const [desc, setDesc] = useState<SessionDescriptor | null>(() => loadDescriptor());
  const [nav, setNav] = useState<Nav>("landing");

  function enter(d: SessionDescriptor) {
    saveDescriptor(d);
    setDesc(d);
  }
  function leave() {
    saveDescriptor(null);
    setDesc(null);
    setNav("landing");
  }

  if (desc?.role === "student") {
    return (
      <div className="app">
        <StudentDashboard desc={desc} onLeave={leave} />
      </div>
    );
  }
  if (desc?.role === "host") {
    return (
      <div className="app">
        <ProfessorConsole desc={desc} onLeave={leave} />
      </div>
    );
  }

  if (nav === "studentJoin")
    return <StudentJoin onJoined={enter} onBack={() => setNav("landing")} />;
  if (nav === "professorCreate")
    return <ProfessorCreate onCreated={enter} onBack={() => setNav("landing")} />;
  return <Landing onStudent={() => setNav("studentJoin")} onProfessor={() => setNav("professorCreate")} />;
}
