import AppHeader from "./app-header.js";
import AppFooter from "./app-footer.js";
import { InlineNotice } from "../inline-notice";
import { useEffect, useState } from "react";
import {
  DesktopUpdateBanner,
  DesktopUpdateModal,
  useDesktopUpdate,
  useUpdateHighlights,
  WhatsNewBanner,
} from "./desktop-update";
import { CHANGELOG_SEEN_KEY, shouldShowWhatsNew, UPDATE_DISMISSED_KEY } from "@/domain/changelog";
import { version as appVersion } from "../../../package.json";
import { NotificationSettings } from "../notifications/settings";
import { ChangelogHistory } from "../changelog/history";
import { CampaignsPage } from "../campaigns/campaigns-page";
import { AnnualLeavePage } from "../annual-leave/annual-leave-page";

/**
 * @param {{
 *   children: import('react').ReactNode,
 *   appearance: ReturnType<typeof import('@/data/use-appearance').useAppearance>,
 *   connected?: boolean,
 *   busy?: boolean,
 *   onDisconnect?: () => void,
 *   notifications?: import('../notifications/settings').NotificationSettingsSource,
 *   campaigns?: { onSessionExpired: (error: unknown) => Promise<void>, loader?: import('@/data/use-campaigns').CampaignDemoLoader, today?: string, accountKey?: string | null } | null,
 *   annualLeave?: import('../annual-leave/annual-leave-page').AnnualLeaveShellSource | null,
 *   settingsOpen?: boolean,
 *   mealsOpen?: boolean,
 *   showMeals?: boolean,
 *   onSection?: (section: 'overview' | 'settings' | 'meals') => void,
 *   onContentActiveChange?: (active: boolean) => void,
 * }} props
 */
export default function AppShell({
  children,
  appearance,
  connected = false,
  busy = false,
  onDisconnect,
  notifications,
  campaigns = null,
  annualLeave = null,
  settingsOpen = false,
  mealsOpen = false,
  showMeals = false,
  onSection,
  onContentActiveChange,
}) {
  const [updateOpen, setUpdateOpen] = useState(false);
  const { update, canCheck, checkState, check } = useDesktopUpdate(() => setUpdateOpen(true));
  const highlights = useUpdateHighlights(update?.version ?? null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState(null);
  const [whatsNewVisible, setWhatsNewVisible] = useState(false);
  const [changelogSeen, setChangelogSeen] = useState(false);
  const [activeSection, setActiveSection] = useState("content");
  const [campaignsMounted, setCampaignsMounted] = useState(false);
  const [annualLeaveMounted, setAnnualLeaveMounted] = useState(false);
  const [campaignsNewCount, setCampaignsNewCount] = useState(0);
  const [changelogVersion, setChangelogVersion] = useState();
  const [changelogOpening, setChangelogOpening] = useState(0);
  const notificationsOpen = connected && activeSection === "notifications";
  const campaignsOpen = connected && activeSection === "campaigns";
  const annualLeaveOpen = connected && activeSection === "annual-leave";
  const changelogOpen = activeSection === "changelog";
  const contentActive = !annualLeaveOpen && !notificationsOpen && !campaignsOpen && !changelogOpen && !updateOpen;
  useEffect(() => {
    try {
      setDismissedUpdateVersion(localStorage.getItem(UPDATE_DISMISSED_KEY));
      const seenVersion = localStorage.getItem(CHANGELOG_SEEN_KEY);
      if (shouldShowWhatsNew(appVersion, seenVersion)) {
        setWhatsNewVisible(true);
      }
    } catch {
      // Depolama okunamazsa sürüm ipuçları sessizce kapalı kalır.
    }
  }, []);
  useEffect(() => {
    if (!connected) {
      setCampaignsMounted(false);
      setAnnualLeaveMounted(false);
      setCampaignsNewCount(0);
      setActiveSection((current) =>
        current === "annual-leave" || current === "campaigns" || current === "notifications" ? "content" : current,
      );
    }
  }, [connected]);
  useEffect(() => {
    onContentActiveChange?.(contentActive);
  }, [contentActive, onContentActiveChange]);
  function markChangelogSeen() {
    try {
      localStorage.setItem(CHANGELOG_SEEN_KEY, appVersion);
    } catch {
      // Depolama yazılamazsa yalnızca bellek durumu güncellenir.
    }
    setWhatsNewVisible(false);
    setChangelogSeen(true);
  }
  function openChangelog(version) {
    markChangelogSeen();
    setChangelogVersion(version);
    setActiveSection("changelog");
  }
  function dismissUpdateBanner() {
    if (!update?.version) return;
    try {
      localStorage.setItem(UPDATE_DISMISSED_KEY, update.version);
    } catch {
      // Depolama yazılamazsa yalnızca oturum boyunca gizlenir.
    }
    setDismissedUpdateVersion(update.version);
  }
  async function handleCheckUpdate() {
    if (await check()) setUpdateOpen(true);
  }
  const showUpdateBanner = Boolean(
    connected &&
    update &&
    !updateOpen &&
    !changelogOpen &&
    dismissedUpdateVersion !== update.version,
  );
  const showWhatsNewBanner = Boolean(connected && !update && !changelogOpen && whatsNewVisible);
  return (
    <div
      className={["app-shell", !connected && "app-shell-public"]
        .filter(Boolean)
        .join(" ")}
    >
      <AppHeader
        appearance={appearance}
        connected={connected}
        busy={busy}
        onDisconnect={onDisconnect}
        settingsOpen={settingsOpen}
        mealsOpen={mealsOpen}
        showMeals={showMeals}
        showAnnualLeave={!!annualLeave}
        annualLeaveOpen={annualLeaveOpen}
        showCampaigns={!!campaigns}
        campaignsOpen={campaignsOpen}
        campaignsNewCount={campaignsNewCount}
        changelogOpen={changelogOpen}
        onSection={(section) => { setActiveSection("content"); onSection?.(section); }}
        onOpenAnnualLeave={() => { setAnnualLeaveMounted(true); setActiveSection("annual-leave"); }}
        onOpenCampaigns={() => { setCampaignsMounted(true); setActiveSection("campaigns"); }}
        updateAvailable={!!update}
        canCheckUpdate={canCheck && !update}
        updateCheckState={checkState}
        onCheckUpdate={handleCheckUpdate}
        onOpenUpdate={() => setUpdateOpen(true)}
        showNotifications={!!notifications}
        notificationsOpen={notificationsOpen}
        onOpenNotifications={() => setActiveSection("notifications")}
      />
      <div className="app-content" data-changelog-open={changelogOpen || undefined}>
        <main>
          {appearance.error && <InlineNotice tone="warning">{appearance.error}</InlineNotice>}
          {showUpdateBanner && (
            <DesktopUpdateBanner
              update={update}
              teaser={highlights.items[0]}
              onOpenUpdate={() => setUpdateOpen(true)}
              onOpenChangelog={openChangelog}
              onDismiss={dismissUpdateBanner}
            />
          )}
          {showWhatsNewBanner && (
            <WhatsNewBanner
              version={appVersion}
              onOpenChangelog={openChangelog}
              onDismiss={markChangelogSeen}
            />
          )}
          <div hidden={annualLeaveOpen || notificationsOpen || campaignsOpen || changelogOpen}>{children}</div>
          {connected && notifications && <NotificationSettings visible={notificationsOpen} source={notifications} />}
          {connected && annualLeaveMounted && annualLeave && (
            <AnnualLeavePage
              visible={annualLeaveOpen}
              onSessionExpired={annualLeave.onSessionExpired}
              loader={annualLeave.loader}
              today={annualLeave.today}
              scope={annualLeave.scope}
              accountKey={annualLeave.accountKey}
              plans={annualLeave.plans}
              planSaving={annualLeave.planSaving}
              planError={annualLeave.planError}
              lockedDates={annualLeave.lockedDates}
              onApplyLeaveDates={annualLeave.onApplyLeaveDates}
              onRemoveLeaveDates={annualLeave.onRemoveLeaveDates}
            />
          )}
          {connected && campaignsMounted && campaigns && (
            <CampaignsPage
              visible={campaignsOpen}
              onSessionExpired={campaigns.onSessionExpired}
              loader={campaigns.loader}
              today={campaigns.today}
              accountKey={campaigns.accountKey}
              onNewCountChange={setCampaignsNewCount}
            />
          )}
          {changelogOpen && <ChangelogHistory targetVersion={changelogVersion} opening={changelogOpening}
            onBack={connected ? undefined : () => setActiveSection("content")} />}
        </main>
        <AppFooter updateAvailable={!connected && !!update}
          canCheckUpdate={!connected && canCheck && !update}
          updateCheckState={checkState}
          changelogSeen={changelogSeen}
          onCheckUpdate={handleCheckUpdate}
          onOpenUpdate={() => setUpdateOpen(true)}
          onOpenChangelog={openChangelog} />
      </div>
      {updateOpen && update && <DesktopUpdateModal update={update} highlights={highlights.items} onClose={() => setUpdateOpen(false)}
        onOpenChangelog={(version) => {
          setUpdateOpen(false);
          openChangelog(version);
          // The modal can reopen the same version while history is already visible.
          setChangelogOpening((opening) => opening + 1);
        }} />}
    </div>
  );
}
