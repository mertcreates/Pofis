export function MealMenuSkeleton() {
  return (
    <div className="meal-menu-skeleton" aria-hidden="true">
      <div className="meal-tray">
        <div className="meal-main-group">
          <div className="meal-main-header"><span className="meal-skeleton-line meal-skeleton-label" /></div>
          <div className="meal-main-focus-grid">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className={`meal-main-focus-card meal-main-focus-card--skeleton${index === 2 ? " meal-main-focus-card--vjt" : ""}`}
              >
                <span className="meal-skeleton-line meal-main-focus-thumb-skeleton" />
                <div className="meal-main-focus-copy">
                  <span className="meal-skeleton-line meal-skeleton-main-title" />
                  {index === 2 && <span className="meal-skeleton-line meal-skeleton-vjt-pill" />}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="meal-sides-list">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="meal-side-row meal-side-row--no-cal">
              <span className="meal-skeleton-line meal-skeleton-label" />
              <span className="meal-side-items meal-skeleton-line" />
            </div>
          ))}
        </div>
      </div>
      <div className="meal-pofi-note">
        <span className="meal-skeleton-line meal-skeleton-avatar" />
        <div className="meal-pofi-bubble meal-skeleton-copy">
          <span className="meal-skeleton-line" />
          <span className="meal-skeleton-line" />
        </div>
      </div>
    </div>
  );
}
