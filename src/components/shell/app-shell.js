import AppHeader from "./app-header.js";
import AppFooter from "./app-footer.js";
import { InlineNotice } from "../inline-notice";
import { useEffect, useState } from "react";
import { DesktopUpdateModal, useDesktopUpdate } from "./desktop-update";
import { NotificationSettings } from "../notifications/settings";
import { ChangelogHistory } from "../changelog/history";
import { CampaignsPage } from "../campaigns/campaigns-page";

/**
 * @param {{
 *   children: import('react').ReactNode,
 *   appearance: ReturnType<typeof import('@/data/use-appearance').useAppearance>,
 *   connected?: boolean,
 *   busy?: boolean,
 *   onDisconnect?: () => void,
 *   notifications?: import('../notifications/settings').NotificationSettingsSource,
 *   campaigns?: { onSessionExpired: (error: unknown) => Promise<void>, loader?: import('@/data/use-campaigns').CampaignDemoLoader, today?: string, accountKey?: string | null } | null,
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
  settingsOpen = false,
  mealsOpen = false,
  showMeals = false,
  onSection,
  onContentActiveChange,
}) {
  const { update, canCheck, checkState, check } = useDesktopUpdate();
  const [updateOpen, setUpdateOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("content");
  const [campaignsMounted, setCampaignsMounted] = useState(false);
  const [campaignsNewCount, setCampaignsNewCount] = useState(0);
  const [changelogVersion, setChangelogVersion] = useState();
  const [changelogOpening, setChangelogOpening] = useState(0);
  const notificationsOpen = connected && activeSection === "notifications";
  const campaignsOpen = connected && activeSection === "campaigns";
  const changelogOpen = activeSection === "changelog";
  const contentActive = !notificationsOpen && !campaignsOpen && !changelogOpen && !updateOpen;
  useEffect(() => {
    if (!connected) {
      setCampaignsMounted(false);
      setCampaignsNewCount(0);
      setActiveSection((current) => (current === "campaigns" || current === "notifications" ? "content" : current));
    }
  }, [connected]);
  useEffect(() => {
    onContentActiveChange?.(contentActive);
  }, [contentActive, onContentActiveChange]);
  function openChangelog(version) {
    setChangelogVersion(version);
    setActiveSection("changelog");
  }
  async function handleCheckUpdate() {
    if (await check()) setUpdateOpen(true);
  }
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
        showCampaigns={!!campaigns}
        campaignsOpen={campaignsOpen}
        campaignsNewCount={campaignsNewCount}
        changelogOpen={changelogOpen}
        onSection={(section) => { setActiveSection("content"); onSection?.(section); }}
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
          <div hidden={notificationsOpen || campaignsOpen || changelogOpen}>{children}</div>
          {connected && notifications && <NotificationSettings visible={notificationsOpen} source={notifications} />}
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
          onCheckUpdate={handleCheckUpdate}
          onOpenUpdate={() => setUpdateOpen(true)}
          onOpenChangelog={openChangelog} />
      </div>
      {updateOpen && update && <DesktopUpdateModal update={update} onClose={() => setUpdateOpen(false)}
        onOpenChangelog={(version) => {
          setUpdateOpen(false);
          openChangelog(version);
          // The modal can reopen the same version while history is already visible.
          setChangelogOpening((opening) => opening + 1);
        }} />}
    </div>
  );
}
