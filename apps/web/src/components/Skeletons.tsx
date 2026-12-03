export function AnnounceSkeletonList({ count = 3 }: { count?: number }) {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Загрузка">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="reborn-card announce-card skeleton-card">
          <div className="announce-header-row">
            <div className="skeleton-bar" style={{ width: '38%', height: 16 }} />
            <div className="skeleton-bar" style={{ width: '24%', height: 14 }} />
          </div>
          <div className="skeleton-bar" style={{ width: '74%', height: 18, marginTop: 4 }} />
          <div className="announce-divider" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div className="skeleton-bar" style={{ width: '100%', height: 13 }} />
            <div className="skeleton-bar" style={{ width: '94%', height: 13 }} />
            <div className="skeleton-bar" style={{ width: '82%', height: 13 }} />
            <div className="skeleton-bar" style={{ width: '60%', height: 13 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TimetableSkeletonList() {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Загрузка расписания">
      <div className="reborn-card skeleton-bar-pill">
        <div className="skeleton-bar" style={{ width: '100%', height: 34, borderRadius: 999 }} />
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="reborn-card day-card skeleton-card">
          <div className="day-header">
            <div className="skeleton-bar" style={{ width: 120, height: 18 }} />
            <div className="skeleton-bar" style={{ width: 78, height: 15 }} />
          </div>
          <div className="day-body" style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {[0, 1].map((p) => (
              <div key={p} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 14, alignItems: 'center' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <div className="skeleton-bar" style={{ width: 34, height: 11 }} />
                  <div className="skeleton-bar" style={{ width: 42, height: 12 }} />
                  <div className="skeleton-bar" style={{ width: 36, height: 11 }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="skeleton-bar" style={{ width: '78%', height: 16 }} />
                  <div className="skeleton-bar" style={{ width: '48%', height: 13 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function MarksSkeletonList() {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Загрузка оценок">
      {[0, 1].map((i) => (
        <div key={i} className="subject-block">
          <div className="subject-outer-header">
            <div className="skeleton-bar" style={{ width: '58%', height: 18 }} />
            <div className="skeleton-bar" style={{ width: 72, height: 26, borderRadius: 999 }} />
          </div>
          <div className="reborn-card grades-table-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {[0, 1, 2].map((r) => (
              <div key={r} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                <div className="skeleton-bar" style={{ width: '62%', height: 15 }} />
                <div className="skeleton-bar" style={{ width: 48, height: 24, borderRadius: 999 }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
