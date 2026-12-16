export function MealMenuSkeleton() {
  return (
    <div className="meal-menu-skeleton" aria-hidden="true">
      <div className="meal-tray">
        <div className="meal-main-group">
          <div className="meal-main-focus-grid meal-main-focus-grid--three">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className={`meal-main-focus-card meal-main-focus-card--skeleton meal-main-focus-card--vertical${index === 2 ? " meal-main-focus-card--vjt" : ""}`}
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
        <div className="meal-sides-stack">
          <div className="meal-sides-grid meal-sides-grid--primary" data-count={2}>
            {[0, 1].map((tile) => (
              <div key={tile} className="meal-side-tile meal-side-tile--horizontal meal-side-tile--skeleton">
                <span className="meal-skeleton-line meal-side-tile-thumb-skeleton" />
                <div className="meal-side-tile-body">
                  <span className="meal-skeleton-line meal-skeleton-label" />
                  <span className="meal-skeleton-line meal-skeleton-main-title" />
                </div>
              </div>
            ))}
          </div>
          <div className="meal-sides-grid meal-sides-grid--secondary" data-count={3}>
            {[0, 1, 2].map((tile) => (
              <div key={tile} className="meal-side-tile meal-side-tile--skeleton">
                <span className="meal-skeleton-line meal-side-tile-thumb-skeleton" />
                <div className="meal-side-tile-body">
                  <span className="meal-skeleton-line meal-skeleton-label" />
                  <span className="meal-skeleton-line meal-skeleton-main-title" />
                </div>
              </div>
            ))}
          </div>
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
