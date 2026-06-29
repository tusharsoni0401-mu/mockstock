export function Landing({
  onStudent,
  onProfessor,
}: {
  onStudent: () => void;
  onProfessor: () => void;
}) {
  return (
    <div className="center-screen">
      <div className="card auth-card">
        <h1 className="big-title">MockStock</h1>
        <p className="tagline">A live classroom trading floor.</p>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="primary" onClick={onStudent}>
            Join as Student
          </button>
          <button onClick={onProfessor}>Host as Professor</button>
        </div>
        <p className="hint">
          Read the order book, time your trades, and finish the session on top.
        </p>
      </div>
    </div>
  );
}
