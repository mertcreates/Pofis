"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, Mail, Phone, Star } from "lucide-react";
import Modal from "@/components/modal.js";
import {
  buildSafeMailtoHref,
  buildSafeTelHref,
  cityLabel,
  formatCampaignEndDate,
  formatEmailDisplay,
  formatFileSize,
  formatPhoneDisplay,
} from "@/lib/campaigns/formatting";
import type { CampaignItem } from "@/lib/campaigns/types";
import { extractSafeHttpsUrl, isSafeCampaignPortalUrl, tokenizeDetailLinks } from "@/lib/campaigns/urls";
import { ui } from "@/lib/ui-text.js";

function formatFactValue(value: string): string {
  return value.replace(/ · /g, "\u00A0· ");
}

export function CampaignDetailModal({
  campaign,
  isFavorite,
  onToggleFavorite,
  onPrev,
  onNext,
  positionLabel,
  onClose,
}: {
  campaign: CampaignItem;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
  onClose: () => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyErrorKey, setCopyErrorKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const copyTimer = useRef<number | null>(null);
  const lastAnnouncementRef = useRef("");

  function announce(message: string) {
    // VoiceOver skips identical back-to-back live-region announcements.
    const next = message === lastAnnouncementRef.current ? `${message}\u00A0` : message;
    lastAnnouncementRef.current = next;
    setAnnouncement(next);
  }

  useEffect(() => {
    setCopiedKey(null);
    setCopyErrorKey(null);
    setAnnouncement("");
    lastAnnouncementRef.current = "";
    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
  }, [campaign.id]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!onPrev && !onNext) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active?.isContentEditable) return;
      if (event.key === "ArrowLeft" && onPrev) {
        event.preventDefault();
        onPrev();
      } else if (event.key === "ArrowRight" && onNext) {
        event.preventDefault();
        onNext();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onPrev, onNext]);

  async function handleCopy(key: string, value: string, message: string) {
    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    setCopyErrorKey(null);
    if (!navigator.clipboard?.writeText) {
      setCopiedKey(null);
      setCopyErrorKey(key);
      announce(ui.campaigns.copyFailed);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setCopyErrorKey(null);
      announce(message);
      copyTimer.current = window.setTimeout(() => {
        setCopiedKey(null);
        setAnnouncement("");
      }, 1800);
    } catch {
      setCopiedKey(null);
      setCopyErrorKey(key);
      announce(ui.campaigns.copyFailed);
    }
  }

  const endDateLabel = useMemo(() => formatCampaignEndDate(campaign.endDate), [campaign.endDate]);
  const metaDescription = `${campaign.category} · ${cityLabel(campaign.city)} · ${ui.campaigns.validUntil(endDateLabel)}`;
  const safeWebsite = useMemo(
    () => (campaign.website ? extractSafeHttpsUrl(campaign.website) : null),
    [campaign.website],
  );
  const safePortalUrl = useMemo(
    () => (isSafeCampaignPortalUrl(campaign.portalUrl) ? campaign.portalUrl : null),
    [campaign.portalUrl],
  );
  const tokenizedDetails = useMemo(
    () => campaign.details.map((line) => tokenizeDetailLinks(line)),
    [campaign.details],
  );
  const facts = useMemo(
    () => [
      { label: ui.campaigns.whoLabel, value: campaign.eligibility },
      campaign.requirement ? { label: ui.campaigns.howLabel, value: campaign.requirement } : null,
      campaign.channel ? { label: ui.campaigns.channelLabel, value: campaign.channel } : null,
    ].filter((fact): fact is { label: string; value: string } => fact !== null),
    [campaign.eligibility, campaign.requirement, campaign.channel],
  );
  const hasContactInfo = campaign.phones.length > 0 || campaign.emails.length > 0 || Boolean(campaign.address);

  const codesBlock = campaign.codes.length > 0 && (
    <div className="campaign-codes-list">
      {campaign.codes.map((entry) => {
        const key = `code:${entry.code}`;
        const copied = copiedKey === key;
        const copyFailed = copyErrorKey === key;
        return (
          <div className="campaign-code-entry" key={entry.code}>
            <div className="campaign-code-row">
              <div className="campaign-code-left">
                <span className="campaign-code-value">{entry.code}</span>
                {entry.note && <span className="campaign-code-note">{entry.note}</span>}
              </div>
              <button
                type="button"
                className="campaign-copy-btn"
                data-copied={copied || undefined}
                data-failed={copyFailed || undefined}
                aria-label={ui.campaigns.copyCodeLabel(entry.code)}
                onClick={() => void handleCopy(key, entry.code, `${entry.code} · ${ui.campaigns.copied}`)}
              >
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copied ? ui.campaigns.copied : ui.campaigns.copy}</span>
              </button>
            </div>
            {copyFailed && (
              <p className="campaign-copy-error" role="alert">{ui.campaigns.copyFailed}</p>
            )}
          </div>
        );
      })}
    </div>
  );

  function renderContactChip(chip: {
    key: string;
    copyValue: string;
    href: string | null;
    displayLabel: string;
    actionLabel: string;
    copyLabel: string;
    copiedAnnouncement: string;
    copiedTitle: string;
    isEmail?: boolean;
  }) {
    const copied = copiedKey === chip.key;
    const copyFailed = copyErrorKey === chip.key;
    const linkClass = chip.isEmail ? "campaign-phone-link campaign-email-link" : "campaign-phone-link";
    const copyBtnClass = chip.isEmail
      ? "campaign-phone-copy-btn campaign-email-copy-btn"
      : "campaign-phone-copy-btn";
    const icon = chip.isEmail ? <Mail size={13} aria-hidden="true" /> : <Phone size={13} aria-hidden="true" />;

    return (
      <div className="campaign-phone-item" key={chip.key}>
        {chip.href ? (
          <a
            className={linkClass}
            href={chip.href}
            aria-label={chip.actionLabel}
          >
            {icon}
            <span>{chip.displayLabel}</span>
          </a>
        ) : (
          <span className={linkClass}>
            {icon}
            <span>{chip.displayLabel}</span>
          </span>
        )}
        <button
          type="button"
          className={copyBtnClass}
          data-copied={copied || undefined}
          data-failed={copyFailed || undefined}
          aria-label={chip.copyLabel}
          title={copied ? chip.copiedTitle : ui.campaigns.copy}
          onClick={() => void handleCopy(chip.key, chip.copyValue, chip.copiedAnnouncement)}
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        </button>
      </div>
    );
  }

  return (
    <Modal
      title={campaign.brand}
      description={metaDescription}
      className="campaign-detail-modal"
      initialFocus="title"
      onClose={onClose}
    >
      <p className="visually-hidden" role="status">{announcement}</p>

      {campaign.rateInFile ? (
        <div className="campaign-offer-box campaign-offer-box--muted">
          <div className="campaign-offer-row">
            <span className="campaign-offer-rate">{ui.campaigns.specialRate}</span>
            <span className="campaign-offer-desc">{ui.campaigns.rateInFileNotice}</span>
          </div>
          {codesBlock}
        </div>
      ) : (campaign.offers.length > 0 || campaign.codes.length > 0) ? (
        <div className="campaign-offer-box">
          {campaign.offers.length > 0 && (
            <div className="campaign-offer-rows">
              {campaign.offers.map((offer, index) => (
                <div className="campaign-offer-row" key={`${offer.rate ?? "text"}-${index}`}>
                  <span className="campaign-offer-rate">{offer.rate ?? ui.campaigns.specialRate}</span>
                  <span className="campaign-offer-desc">{offer.text}</span>
                </div>
              ))}
            </div>
          )}
          {codesBlock}
        </div>
      ) : null}

      {facts.length > 0 && (
        <dl className="campaign-facts">
          {facts.map((fact) => (
            <div className="campaign-fact" key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{formatFactValue(fact.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {campaign.details.length > 0 && (
        <section className="campaign-details-section" aria-label={ui.campaigns.detailsHeading}>
          <h3>{ui.campaigns.detailsHeading}</h3>
          <ul className="campaign-details-list">
            {tokenizedDetails.map((tokens, index) => (
              <li key={index}>
                {tokens.map((token, tokenIndex) =>
                  token.type === "link" ? (
                    <a
                      key={`${token.href}-${tokenIndex}`}
                      className="campaign-inline-link"
                      href={token.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {token.label}
                      <span className="visually-hidden"> ({ui.campaigns.opensNewTab})</span>
                    </a>
                  ) : (
                    token.text
                  ),
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {campaign.files.length > 0 && (
        <div className="campaign-files-list">
          {campaign.files.map((file) => {
            const sizeLabel = formatFileSize(file.sizeBytes);
            return (
              <div className="campaign-file-row" key={file.id}>
                <div className="campaign-file-info">
                  <FileText size={15} aria-hidden="true" />
                  <div className="campaign-file-copy">
                    <span className="campaign-file-name">{file.name}</span>
                    <span className="campaign-file-meta">
                      {sizeLabel && (
                        <>
                          <span className="campaign-file-size">{sizeLabel}</span>
                          {" · "}
                        </>
                      )}
                      {ui.campaigns.filePortalNote}
                    </span>
                  </div>
                </div>
                {safePortalUrl && (
                  <a
                    className="campaign-file-portal-link"
                    href={safePortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={ui.campaigns.fileOpenInPortalLabel(file.name)}
                  >
                    <span>{ui.campaigns.openPortal}</span>
                    <ExternalLink size={13} aria-hidden="true" />
                    <span className="visually-hidden"> ({ui.campaigns.opensNewTab})</span>
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      {hasContactInfo && (
        <section className="campaign-contact" aria-label={ui.campaigns.contactHeading}>
          {(campaign.phones.length > 0 || campaign.emails.length > 0) && (
            <>
              <div className="campaign-phones">
                {campaign.phones.map((phone, index) => {
                  const displayLabel = formatPhoneDisplay(phone.label, phone.value);
                  return renderContactChip({
                    key: `phone:${phone.value}:${index}`,
                    copyValue: phone.value,
                    href: buildSafeTelHref(phone.value),
                    displayLabel,
                    actionLabel: ui.campaigns.callPhoneAriaLabel(phone.value),
                    copyLabel: ui.campaigns.copyPhoneAriaLabel(phone.value),
                    copiedAnnouncement: `${displayLabel} · ${ui.campaigns.phoneCopied}`,
                    copiedTitle: ui.campaigns.phoneCopied,
                  });
                })}
                {campaign.emails.map((email, index) => {
                  const displayLabel = formatEmailDisplay(email.label, email.value);
                  return renderContactChip({
                    key: `email:${email.value}:${index}`,
                    copyValue: email.value,
                    href: buildSafeMailtoHref(email.value),
                    displayLabel,
                    actionLabel: ui.campaigns.mailEmailAriaLabel(email.value),
                    copyLabel: ui.campaigns.copyEmailAriaLabel(email.value),
                    copiedAnnouncement: `${displayLabel} · ${ui.campaigns.emailCopied}`,
                    copiedTitle: ui.campaigns.emailCopied,
                    isEmail: true,
                  });
                })}
              </div>
              {(copyErrorKey?.startsWith("phone:") || copyErrorKey?.startsWith("email:")) && (
                <p className="campaign-copy-error" role="alert">{ui.campaigns.copyFailed}</p>
              )}
            </>
          )}
          {campaign.address && <p className="campaign-address">{campaign.address}</p>}
        </section>
      )}

      <div className="campaign-modal-actions">
        <div className="campaign-modal-links">
          {safeWebsite ? (
            <>
              <a
                className="button-link primary"
                href={safeWebsite}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{ui.campaigns.openWebsite}</span>
                <ExternalLink size={14} aria-hidden="true" />
                <span className="visually-hidden"> ({ui.campaigns.opensNewTab})</span>
              </a>
              {safePortalUrl && (
                <a
                  className="campaign-portal-link"
                  href={safePortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{ui.campaigns.portalShort}</span>
                  <ExternalLink size={14} aria-hidden="true" />
                  <span className="visually-hidden"> ({ui.campaigns.opensNewTab})</span>
                </a>
              )}
            </>
          ) : safePortalUrl ? (
            <a
              className="button-link primary"
              href={safePortalUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{ui.campaigns.openPortal}</span>
              <ExternalLink size={14} aria-hidden="true" />
              <span className="visually-hidden"> ({ui.campaigns.opensNewTab})</span>
            </a>
          ) : null}
        </div>
        {onToggleFavorite && (
          <button
            type="button"
            className={`campaign-modal-fav-btn${isFavorite ? " is-favorited" : ""}`}
            aria-pressed={!!isFavorite}
            onClick={onToggleFavorite}
          >
            <Star size={14} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
            <span>{isFavorite ? ui.campaigns.removeFavorite : ui.campaigns.addFavorite}</span>
          </button>
        )}
      </div>

      {(onPrev || onNext || positionLabel) && (
        <nav className="campaign-modal-nav" aria-label={ui.campaigns.title}>
          <button
            type="button"
            className="campaign-modal-nav-btn"
            onClick={onPrev}
            disabled={!onPrev}
            aria-label={ui.campaigns.prevCampaign}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            <span>{ui.campaigns.prevShort}</span>
          </button>
          {positionLabel && <span className="campaign-modal-pos">{positionLabel}</span>}
          <button
            type="button"
            className="campaign-modal-nav-btn"
            onClick={onNext}
            disabled={!onNext}
            aria-label={ui.campaigns.nextCampaign}
          >
            <span>{ui.campaigns.nextShort}</span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </nav>
      )}
    </Modal>
  );
}
