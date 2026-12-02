"use client";

import { useEffect, useRef, useState } from "react";
import { version as currentVersion } from "../../../package.json";
import { changelog as bundledChangelog } from "@/data/changelog";
import {
  compareChangelogVersions,
  parseChangelog,
  type ChangelogRelease,
} from "@/domain/changelog";
import { ui } from "@/lib/ui-text.js";
import { ChangelogNoteText } from "./note-text";
import "./history.css";

export const INITIAL_VISIBLE_RELEASES = 5;

type ChangelogGroupKind = "features" | "fixes" | "maintenance";

const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function releaseId(version: string) {
  return `surum-${version.replaceAll(".", "-")}`;
}

function releaseGroups(release: ChangelogRelease) {
  return [
    ["features", ui.changelog.categories.features, release.features],
    ["fixes", ui.changelog.categories.fixes, release.fixes],
    ["maintenance", ui.changelog.categories.maintenance, release.maintenance],
  ].filter(
    (group): group is [ChangelogGroupKind, string, readonly string[]] => !!group[2]?.length,
  );
}

export function ChangelogHistory({
  targetVersion,
  opening,
  onBack,
  initialReleases = bundledChangelog,
  installedVersion = currentVersion,
}: {
  targetVersion?: string;
  opening: number;
  onBack?: () => void;
  initialReleases?: readonly ChangelogRelease[];
  installedVersion?: string;
}) {
  const [releases, setReleases] = useState<readonly ChangelogRelease[]>(initialReleases);
  const [showAll, setShowAll] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const releaseHeadingRefs = useRef(new Map<string, HTMLHeadingElement>());
  const pendingRevealVersionRef = useRef<string | null>(null);
  const lastNavigationKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialReleases !== bundledChangelog) return;
    let active = true;
    fetch("/api/changelog", { cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const next = parseChangelog((await response.json()).releases);
        if (active) setReleases(next);
      })
      .catch(error => console.warn(ui.diagnostics.changelogLoadFailed,
        error instanceof Error ? error.message : "UnknownError"));
    return () => { active = false; };
  }, [initialReleases]);

  const targetIndex = targetVersion
    ? releases.findIndex(entry => entry.version === targetVersion)
    : -1;
  const effectiveShowAll = showAll || targetIndex >= INITIAL_VISIBLE_RELEASES;
  const visibleReleases = effectiveShowAll
    ? releases
    : releases.slice(0, INITIAL_VISIBLE_RELEASES);
  const hiddenCount = Math.max(0, releases.length - visibleReleases.length);

  useEffect(() => {
    const navigationKey = `${opening}:${targetVersion ?? ""}:${targetIndex >= 0 ? "found" : "missing"}`;
    if (lastNavigationKeyRef.current === navigationKey) return;
    lastNavigationKeyRef.current = navigationKey;

    if (targetIndex > 0 && targetVersion) {
      const stopEl = typeof document !== "undefined"
        ? document.getElementById(releaseId(targetVersion))
        : null;
      stopEl?.scrollIntoView?.({ block: "start", behavior: "instant" });
      releaseHeadingRefs.current.get(targetVersion)?.focus({ preventScroll: true });
      return;
    }

    window.scrollTo?.({ top: 0, behavior: "instant" });
    titleRef.current?.focus({ preventScroll: true });
  }, [opening, targetVersion, targetIndex]);

  useEffect(() => {
    if (!showAll || !pendingRevealVersionRef.current) return;
    const revealedVersion = pendingRevealVersionRef.current;
    pendingRevealVersionRef.current = null;
    releaseHeadingRefs.current.get(revealedVersion)?.focus({ preventScroll: true });
  }, [showAll]);

  return (
    <section className="changelog-page" aria-labelledby="changelog-title">
      <header className="changelog-header">
        <h1
          id="changelog-title"
          ref={titleRef}
          tabIndex={-1}
          data-changelog-version={targetVersion}
        >
          {ui.changelog.title}
        </h1>
        {onBack && (
          <button type="button" className="text-button changelog-back" onClick={onBack}>
            {ui.changelog.back}
          </button>
        )}
      </header>
      <ol className="changelog-timeline">
        {visibleReleases.map((release, index) => {
          const isCurrent = release.version === installedVersion;
          const isNew = !isCurrent && compareChangelogVersions(release.version, installedVersion) > 0;
          const isTarget = release.version === targetVersion;
          const id = releaseId(release.version);
          return (
            <li
              className="changelog-stop"
              data-latest={index === 0 || undefined}
              data-target={isTarget || undefined}
              key={release.version}
            >
              <article
                className="changelog-release"
                id={id}
                aria-labelledby={`${id}-title`}
                aria-current={isCurrent ? "true" : undefined}
              >
                <header className="changelog-meta">
                  <div className="changelog-meta-heading">
                    <h2
                      id={`${id}-title`}
                      tabIndex={-1}
                      ref={node => {
                        if (node) releaseHeadingRefs.current.set(release.version, node);
                        else releaseHeadingRefs.current.delete(release.version);
                      }}
                    >
                      v{release.version}
                    </h2>
                    <time dateTime={release.publishedOn}>
                      {dateFormatter.format(new Date(`${release.publishedOn}T12:00:00Z`))}
                    </time>
                  </div>
                  {isCurrent && (
                    <span className="changelog-badge is-current">{ui.changelog.current}</span>
                  )}
                  {isNew && (
                    <span className="changelog-badge is-new">{ui.changelog.newRelease}</span>
                  )}
                </header>
                <div className="changelog-rail" aria-hidden="true">
                  <span className="changelog-marker" />
                </div>
                <div className="changelog-body">
                  {release.summary && <p className="changelog-summary">{release.summary}</p>}
                  <div className="changelog-groups">
                    {releaseGroups(release).map(([kind, title, items]) => (
                      <section className={`changelog-group is-${kind}`} key={kind}>
                        <h3 className="changelog-group-title">
                          <span className="changelog-group-dot" aria-hidden="true" />
                          {title}
                        </h3>
                        <ul className="changelog-list">
                          {items.map(item => (
                            <li key={item}>
                              <ChangelogNoteText text={item} />
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
      {hiddenCount > 0 && (
        <div className="changelog-older-row">
          <div className="changelog-older-slot">
            <button
              type="button"
              className="changelog-older"
              onClick={() => {
                pendingRevealVersionRef.current =
                  releases[INITIAL_VISIBLE_RELEASES]?.version ?? null;
                setShowAll(true);
              }}
            >
              {ui.changelog.showOlder(hiddenCount)}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
